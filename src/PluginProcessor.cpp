#include "PluginProcessor.h"
#include "PluginEditor.h"

FringeAudioProcessor::FringeAudioProcessor()
    : AudioProcessor (BusesProperties()
                          .withOutput ("Output", juce::AudioChannelSet::stereo(), true)),
      apvts (*this, nullptr, "PARAMS", createParameterLayout()),
      values_ (apvts)
{
}

FringeAudioProcessor::ParamValues::ParamValues (juce::AudioProcessorValueTreeState& state)
{
    auto find = [&state] (const juce::String& id) {
        auto* v = state.getRawParameterValue (id);
        jassert (v != nullptr);
        return v;
    };
    volume = find ("volume");
    speed = find ("speed");
    freq = find ("freq");
    slit = find ("slit");
    slitW = find ("slitW");
    sens = find ("sens");
    filter = find ("filter");
    reverb = find ("reverb");
    release = find ("release");
    preset = find ("preset");
    midiMode = find ("midiMode");
    scaleMode = find ("scaleMode");
    droneMode = find ("droneMode");
    gate = find ("gate");
    sourceX = find ("sourceX");
    detectorX = find ("detectorX");
    for (int i = 0; i < 3; ++i)
    {
        const auto n = "lfo" + juce::String (i + 1);
        lfos[static_cast<size_t> (i)] = { find (n + "Rate"), find (n + "Depth"), find (n + "Target") };
    }
}

juce::AudioProcessorValueTreeState::ParameterLayout FringeAudioProcessor::createParameterLayout()
{
    std::vector<std::unique_ptr<juce::RangedAudioParameter>> params;

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "volume", 2 }, "Volume",
        juce::NormalisableRange<float> { 0.0f, 1.0f, 0.01f }, 0.48f));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "speed", 2 }, "Speed",
        juce::NormalisableRange<float> { 0.2f, 2.0f, 0.01f }, 0.72f));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "freq", 2 }, "Freq",
        juce::NormalisableRange<float> { 15.0f, 100.0f, 0.1f }, 28.0f));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "slit", 2 }, "Slit/Gap",
        juce::NormalisableRange<float> { 0.008f, 0.15f, 0.001f }, 0.035f));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "slitW", 2 }, "Width/Brush",
        juce::NormalisableRange<float> { 0.004f, 0.06f, 0.001f }, 0.014f));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "sens", 2 }, "Sensitivity",
        juce::NormalisableRange<float> { 0.1f, 5.0f, 0.01f }, 1.15f));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "filter", 2 }, "Filter",
        juce::NormalisableRange<float> { 200.0f, 12000.0f, 1.0f, 0.3f }, 1100.0f));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "reverb", 2 }, "Reverb",
        juce::NormalisableRange<float> { 0.0f, 1.0f, 0.01f }, 0.58f));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "release", 2 }, "Release",
        juce::NormalisableRange<float> { 0.05f, 3.0f, 0.01f }, 0.7f));

    params.push_back (std::make_unique<juce::AudioParameterChoice> (
        juce::ParameterID { "preset", 2 }, "Preset",
        juce::StringArray { "Single Slit", "Double Slit", "Convex Lens", "Diffraction",
                            "Mach-Zehnder", "Draw", "Open Field" },
        0));

    params.push_back (std::make_unique<juce::AudioParameterChoice> (
        juce::ParameterID { "midiMode", 2 }, "MIDI Mode",
        juce::StringArray { "Parity (pulse)", "Enhanced (hold)" },
        0));

    params.push_back (std::make_unique<juce::AudioParameterBool> (
        juce::ParameterID { "scaleMode", 2 }, "Scale", true));
    params.push_back (std::make_unique<juce::AudioParameterBool> (
        juce::ParameterID { "droneMode", 2 }, "Drone", false));
    params.push_back (std::make_unique<juce::AudioParameterBool> (
        juce::ParameterID { "gate", 2 }, "Source Gate", true));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "sourceX", 2 }, "Source X",
        juce::NormalisableRange<float> { 0.02f, 0.45f, 0.001f }, 0.06f));

    params.push_back (std::make_unique<juce::AudioParameterFloat> (
        juce::ParameterID { "detectorX", 2 }, "Detector X",
        juce::NormalisableRange<float> { 0.55f, 0.98f, 0.001f }, fringe::kDetC));

    // LFO 1–3
    for (int i = 0; i < 3; ++i)
    {
        const juce::String n = juce::String (i + 1);
        params.push_back (std::make_unique<juce::AudioParameterFloat> (
            juce::ParameterID { "lfo" + n + "Rate", 2 }, "LFO" + n + " Rate",
            juce::NormalisableRange<float> { 0.0f, 8.0f, 0.01f }, 0.0f));
        params.push_back (std::make_unique<juce::AudioParameterFloat> (
            juce::ParameterID { "lfo" + n + "Depth", 2 }, "LFO" + n + " Depth",
            juce::NormalisableRange<float> { 0.0f, 1.0f, 0.01f }, 0.0f));
        params.push_back (std::make_unique<juce::AudioParameterChoice> (
            juce::ParameterID { "lfo" + n + "Target", 2 }, "LFO" + n + " ->",
            juce::StringArray { "Freq", "Speed", "Slit", "Sens", "Filter", "Reverb" },
            i % 6));
    }

    return { params.begin(), params.end() };
}

void FringeAudioProcessor::prepareToPlay (double sampleRate, int samplesPerBlock)
{
    engine_.prepare (sampleRate, samplesPerBlock);
    pushParamsToEngine();
}

void FringeAudioProcessor::releaseResources() {}

bool FringeAudioProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    const auto& out = layouts.getMainOutputChannelSet();
    return out == juce::AudioChannelSet::mono() || out == juce::AudioChannelSet::stereo();
}

void FringeAudioProcessor::pushParamsToEngine()
{
    fringe::EngineParams p;
    p.volume = values_.volume->load();
    p.speed = values_.speed->load();
    p.freq = values_.freq->load();
    p.slit = values_.slit->load();
    p.slitW = values_.slitW->load();
    p.sensitivity = values_.sens->load();
    p.filterHz = values_.filter->load();
    p.reverb = values_.reverb->load();
    p.release = values_.release->load();
    p.preset = static_cast<int> (values_.preset->load());
    p.midiMode = static_cast<int> (values_.midiMode->load());
    p.scaleMode = values_.scaleMode->load() > 0.5f;
    p.droneMode = values_.droneMode->load() > 0.5f;
    p.gate = values_.gate->load() > 0.5f;
    p.sourceX = values_.sourceX->load();
    p.detectorX = values_.detectorX->load();

    for (size_t i = 0; i < p.lfos.size(); ++i)
    {
        p.lfos[i].rate = values_.lfos[i].rate->load();
        p.lfos[i].depth = values_.lfos[i].depth->load();
        p.lfos[i].target = static_cast<int> (values_.lfos[i].target->load());
    }

    engine_.setParams (p);
}

void FringeAudioProcessor::handleMidi (juce::MidiBuffer& midi)
{
    for (const auto metadata : midi)
    {
        const auto msg = metadata.getMessage();
        if (msg.isNoteOn())
        {
            engine_.noteOn (msg.getNoteNumber(), msg.getFloatVelocity());
            if (auto* p = apvts.getParameter ("freq"))
            {
                const float sim = fringe::midiNoteToSimFreq (msg.getNoteNumber());
                p->beginChangeGesture();
                p->setValueNotifyingHost (p->convertTo0to1 (sim));
                p->endChangeGesture();
            }
        }
        else if (msg.isNoteOff())
        {
            engine_.noteOff (msg.getNoteNumber());
        }
        else if (msg.isController())
        {
            if (msg.getControllerNumber() == 1)
            {
                const float freq = 15.0f + msg.getControllerValue() / 127.0f * 85.0f;
                if (auto* p = apvts.getParameter ("freq"))
                {
                    p->beginChangeGesture();
                    p->setValueNotifyingHost (p->convertTo0to1 (freq));
                    p->endChangeGesture();
                }
            }
            else if (msg.getControllerNumber() == 74)
            {
                const float hz = 200.0f + msg.getControllerValue() / 127.0f * 11800.0f;
                if (auto* p = apvts.getParameter ("filter"))
                {
                    p->beginChangeGesture();
                    p->setValueNotifyingHost (p->convertTo0to1 (hz));
                    p->endChangeGesture();
                }
            }
        }
        else if (msg.isAllNotesOff() || msg.isAllSoundOff())
        {
            engine_.noteOff (-1);
        }
    }
}

void FringeAudioProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi)
{
    juce::ScopedNoDenormals noDenormals;
    pushParamsToEngine();
    handleMidi (midi);
    midi.clear();

    buffer.clear();
    auto* left = buffer.getWritePointer (0);
    auto* right = buffer.getNumChannels() > 1 ? buffer.getWritePointer (1) : left;
    engine_.process (left, right, buffer.getNumSamples());
}

void FringeAudioProcessor::setCurrentProgram (int index)
{
    currentProgram_ = juce::jlimit (0, getNumPrograms() - 1, index);
    if (auto* p = apvts.getParameter ("preset"))
    {
        p->beginChangeGesture();
        p->setValueNotifyingHost (p->convertTo0to1 (static_cast<float> (currentProgram_)));
        p->endChangeGesture();
    }
}

const juce::String FringeAudioProcessor::getProgramName (int index)
{
    index = juce::jlimit (0, getNumPrograms() - 1, index);
    return fringe::presetName (static_cast<fringe::Preset> (index));
}

juce::AudioProcessorEditor* FringeAudioProcessor::createEditor()
{
    return new FringeAudioProcessorEditor (*this);
}

void FringeAudioProcessor::getStateInformation (juce::MemoryBlock& destData)
{
    if (auto xml = apvts.copyState().createXml())
        copyXmlToBinary (*xml, destData);
}

void FringeAudioProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    if (auto xml = getXmlFromBinary (data, sizeInBytes))
        if (xml->hasTagName (apvts.state.getType()))
            apvts.replaceState (juce::ValueTree::fromXml (*xml));
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new FringeAudioProcessor();
}
