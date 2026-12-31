// Drives FringeEngine the way a host does: one audio thread, one editor thread.
// Build with -DFRINGE_TSAN=ON to have ThreadSanitizer report unsynchronised access.
//
// Inside the audio callback the test also counts heap allocations and frees (normal build)
// and blocking mutex locks (Linux). Both must stay at zero from the first block on.

#include "core/FringeEngine.h"

#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <new>
#include <thread>
#include <vector>

namespace
{
thread_local bool inCallback = false;
std::atomic<int> callbackHeapUse { 0 };
std::atomic<int> callbackLocks { 0 };
int failures = 0;

void check (bool ok, const char* what)
{
    std::printf ("%s  %s\n", ok ? "ok  " : "FAIL", what);
    if (! ok)
        ++failures;
}

struct CallbackScope
{
    CallbackScope()  { inCallback = true; }
    ~CallbackScope() { inCallback = false; }
};
} // namespace

#if ! FRINGE_TSAN // ThreadSanitizer brings its own operator new; the normal build does the counting
void* operator new (std::size_t n)
{
    if (inCallback)
        ++callbackHeapUse;
    if (void* p = std::malloc (n > 0 ? n : 1))
        return p;
    throw std::bad_alloc();
}
void operator delete (void* p) noexcept
{
    if (inCallback && p != nullptr)
        ++callbackHeapUse;
    std::free (p);
}
void operator delete (void* p, std::size_t) noexcept { operator delete (p); }
#endif

#if FRINGE_WRAP_MUTEX
#include <pthread.h>
extern "C" int __real_pthread_mutex_lock (pthread_mutex_t*);
extern "C" int __wrap_pthread_mutex_lock (pthread_mutex_t* m)
{
    if (inCallback)
        ++callbackLocks;
    return __real_pthread_mutex_lock (m);
}
#endif

namespace
{
constexpr double kRate = 48000.0;
constexpr int kBlock = 128;

using fringe::EngineParams;
using fringe::FringeEngine;
using fringe::Preset;

struct Block
{
    float left[kBlock] {}, right[kBlock] {};
    bool finite() const
    {
        for (int i = 0; i < kBlock; ++i)
            if (! std::isfinite (left[i]) || ! std::isfinite (right[i]))
                return false;
        return true;
    }
};

// What processBlock does: push the parameters, apply MIDI, render.
void audioBlock (FringeEngine& engine, const EngineParams& p, int block, Block& out)
{
    CallbackScope scope;
    engine.setParams (p);
    if (block % 23 == 0)
        engine.noteOn (21 + block % 88, 0.8f);
    if (block % 23 == 11)
        engine.noteOff (-1);
    engine.process (out.left, out.right, kBlock);
}

// Visits every preset, and spends half of the time in Draw, where the editor paints.
EngineParams paramsFor (int block)
{
    EngineParams p;
    const int step = block / 40;
    p.preset = step % 2 == 0 ? static_cast<int> (Preset::Draw) : (step / 2) % static_cast<int> (Preset::Count);
    p.midiMode = (block / 160) % 2;
    p.slit = 0.02f + 0.001f * static_cast<float> (block % 50);
    p.sourceX = 0.05f + 0.001f * static_cast<float> (block % 60);
    p.lfos[0] = { 4.0f, 0.5f, 2, 0.0f };
    return p;
}

void editorThread (FringeEngine& engine, std::atomic<bool>& stop, int& snapshots)
{
    fringe::FieldSnapshot snap;
    for (int i = 0; ! stop.load(); ++i)
    {
        const float t = static_cast<float> (i % 100) / 100.0f;
        engine.paintAt (0.2f + 0.6f * t, t, 0.012f, i % 5 == 0);
        if (i % 7 == 0)  engine.noteOnFromUi (48 + i % 40, 0.9f);
        if (i % 11 == 0) engine.fireWavefrontFromUi (0.95f);
        if (i % 13 == 0) engine.setSourceX (t);
        if (i % 17 == 0) engine.setDetectorX (t);
        if (i % 61 == 0) engine.clearDrawing();
        (void) engine.isDrawPreset();
        (void) (engine.getSourceX() + engine.getDetectorX());
        if (engine.pullSnapshot (snap))
            ++snapshots;
        std::this_thread::sleep_for (std::chrono::microseconds (100));
    }
}

void testAudioAgainstEditor()
{
    FringeEngine engine;
    engine.prepare (kRate, kBlock);

    std::atomic<bool> stop { false };
    int snapshots = 0;
    bool finite = true;
    std::thread editor ([&] { editorThread (engine, stop, snapshots); });

    // The host may stop audio and prepare again while the editor stays open and in use.
    for (int run = 0; run < 3; ++run)
    {
        std::thread audio ([&] {
            Block out;
            for (int b = 0; b < 800; ++b)
            {
                audioBlock (engine, paramsFor (b), b, out);
                finite = finite && out.finite();
            }
            // End in Draw, so that the editor is painting during the next prepare().
            audioBlock (engine, paramsFor (0), 1, out);
        });
        audio.join();
        for (int i = 0; i < 20; ++i)
        {
            engine.prepare (kRate, kBlock);
            std::this_thread::sleep_for (std::chrono::microseconds (200));
        }
    }

    stop = true;
    editor.join();
    check (finite, "audio stays finite while the editor paints, clears and plays notes");
    check (snapshots > 0, "the editor receives snapshots of the field");
#if ! FRINGE_TSAN
    check (callbackHeapUse == 0, "the audio callback never touches the heap");
    if (callbackHeapUse != 0)
        std::printf ("      %d heap calls\n", callbackHeapUse.load());
#endif
#if FRINGE_WRAP_MUTEX
    check (callbackLocks == 0, "the audio callback never takes a blocking lock");
    if (callbackLocks != 0)
        std::printf ("      %d locks\n", callbackLocks.load());
#endif
}

EngineParams slitWithLfo()
{
    EngineParams p;
    p.slit = 0.035f;
    p.lfos[0] = { 8.0f, 1.0f, 2, 0.0f };
    return p;
}

// The slit that slitWithLfo() reaches on its first block. A neighbour that sits exactly there
// is what used to make this engine skip its own optics rebuild.
EngineParams neighbourSlit()
{
    const float phase = 8.0f * static_cast<float> (kBlock / kRate);
    EngineParams p;
    p.preset = static_cast<int> (Preset::DoubleSlit);
    p.slit = 0.035f + 0.071f * std::sin (phase * 6.2831853f);
    return p;
}

std::vector<float> renderBesideNeighbour (FringeEngine* neighbour)
{
    FringeEngine engine;
    engine.prepare (kRate, kBlock);
    std::vector<float> audio;
    Block mine, theirs;
    for (int b = 0; b < 600; ++b)
    {
        engine.setParams (slitWithLfo());
        if (neighbour != nullptr)
        {
            neighbour->setParams (neighbourSlit());
            neighbour->process (theirs.left, theirs.right, kBlock);
        }
        engine.process (mine.left, mine.right, kBlock);
        audio.insert (audio.end(), mine.left, mine.left + kBlock);
        audio.insert (audio.end(), mine.right, mine.right + kBlock);
    }
    return audio;
}

void testTwoInstances()
{
    const auto alone = renderBesideNeighbour (nullptr);
    FringeEngine neighbour;
    neighbour.prepare (kRate, kBlock);
    check (alone == renderBesideNeighbour (&neighbour), "a second instance does not change one sample of the first");

    // Hosts render tracks in parallel: same check with the neighbour on its own thread.
    std::atomic<bool> stop { false };
    std::thread other ([&] {
        Block out;
        for (int b = 0; ! stop.load(); ++b)
            audioBlock (neighbour, paramsFor (b), b, out);
    });
    const bool same = alone == renderBesideNeighbour (nullptr);
    stop = true;
    other.join();
    check (same, "nor does one that renders at the same time on another thread");
}
} // namespace

int main()
{
    testAudioAgainstEditor();
    testTwoInstances();
    std::printf (failures == 0 ? "all passed\n" : "%d failed\n", failures);
    return failures == 0 ? 0 : 1;
}
