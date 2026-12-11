// Check calls on iOS (App/Speech.cs): AVSpeechSynthesizer with a voice of the civilization's language only.
#import <AVFoundation/AVFoundation.h>

static AVSpeechSynthesizer *ccSynth;

static AVSpeechSynthesisVoice *CCVoiceFor(NSString *langs)
{
    NSArray<AVSpeechSynthesisVoice *> *all = [AVSpeechSynthesisVoice speechVoices];
    for (NSString *tag in [langs componentsSeparatedByString:@","]) {
        for (AVSpeechSynthesisVoice *v in all) {
            NSString *l = [v.language stringByReplacingOccurrencesOfString:@"_" withString:@"-"];
            if ([l caseInsensitiveCompare:tag] == NSOrderedSame) return v;
            if (tag.length == 2 && [[l lowercaseString] hasPrefix:[[tag lowercaseString] stringByAppendingString:@"-"]]) return v;
        }
    }
    return nil;
}

extern "C" {
    void CC_SpeechWarm(void)
    {
        if (!ccSynth) ccSynth = [[AVSpeechSynthesizer alloc] init];
        (void)[AVSpeechSynthesisVoice speechVoices];
    }

    int CC_Speak(const char *text, const char *langs, float pitch, float rate, float volume)
    {
        if (!text || !langs) return 0;
        AVSpeechSynthesisVoice *voice = CCVoiceFor([NSString stringWithUTF8String:langs]);
        if (!voice) return 0;
        CC_SpeechWarm();
        // Unity's audio session is left as it is: the call follows the same silent-switch rules as the game's sounds
        [ccSynth stopSpeakingAtBoundary:AVSpeechBoundaryImmediate];
        AVSpeechUtterance *u = [AVSpeechUtterance speechUtteranceWithString:[NSString stringWithUTF8String:text]];
        u.voice = voice;
        u.pitchMultiplier = MAX(0.5f, MIN(2.0f, pitch * 1.25f));   // the web's 0.75–0.85 on a 0.5–2 scale
        u.rate = AVSpeechUtteranceDefaultSpeechRate * rate;
        u.volume = MIN(1.0f, volume * 1.1f);
        [ccSynth speakUtterance:u];
        return 1;
    }
}
