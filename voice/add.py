#!/usr/bin/env python3
"""Adds or replaces recordings in announcer.bin, in the same voice. Not part of the app: only for whoever changes it.

    python add.py <model folder> "Viking press" "Set 13" ...

The model folder holds model_fp16.onnx, am_michael.bin and tokenizer.json from huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX
(the first in onnx/, the second in voices/). Also needs: pip install onnxruntime espeakng-loader numpy, and lame.
Afterwards raise the number behind '/voice/' in sw.js, so phones fetch the file again. Names of exercises go in as one: "Leg curl", not "Leg curls".

announcer.bin: the length of the index (4 bytes), the index as JSON {phrase: [start, length]}, then the recordings as MP3."""
import ctypes, json, os, re, struct, subprocess, sys, numpy as np, onnxruntime as ort, espeakng_loader as el

HERE, RATE = os.path.dirname(os.path.abspath(__file__)), 24000
LOWER, SPEED = .84, .96  # how far the voice is lowered, like a tape that runs slow, and how fast it speaks before that
SOUNDS = sorted({'ʔˌn̩': 'tᵊn', 'ʔn̩': 'tᵊn', 'ʔn': 'tᵊn', 'ʔ': 't', 'a^ɪ': 'I', 'a^ʊ': 'W', 'd^ʒ': 'ʤ', 'e^ɪ': 'A', 'e': 'A', 't^ʃ': 'ʧ', 'ɔ^ɪ': 'Y', 'ə^l': 'ᵊl', 'ʲ': '', 'ɚ': 'əɹ', 'r': 'ɹ', 'x': 'k', 'ç': 'k', 'ɐ': 'ə', 'ɬ': 'l', '̃': ''}.items(), key=lambda kv: -len(kv[0]))

def key(t):  # the same as plainly() in app.js
    t = re.sub(r"[^a-z0-9. ]+", ' ', t.lower().replace('&', ' and ').replace("'", '')); return ' '.join(re.sub(r'\.(?!\d)', ' ', t).split())
def phonemes(text):
    lib = ctypes.CDLL(el.get_library_path()); lib.espeak_Initialize(2, 0, el.get_data_path().encode(), 0); lib.espeak_SetVoiceByName(b'en-us')
    lib.espeak_TextToPhonemes.restype = ctypes.c_char_p; lib.espeak_TextToPhonemes.argtypes = [ctypes.POINTER(ctypes.c_char_p), ctypes.c_int, ctypes.c_int]
    p, out = ctypes.c_char_p(text.encode()), []
    while p.value: out.append((lib.espeak_TextToPhonemes(ctypes.byref(p), 1, (ord('^') << 8) | 0x82) or b'').decode().strip())
    s = ' '.join(out)
    for a, b in SOUNDS: s = s.replace(a, b)
    return s.replace('o^ʊ', 'O').replace('ɜːɹ', 'ɜɹ').replace('ɜː', 'ɜɹ').replace('ɪə', 'iə').replace('ː', '').replace('^', '') + '.'
def lower(x):
    X = np.fft.rfft(x, int(2 ** np.ceil(np.log2(len(x) * 2)))); big = np.fft.irfft(np.pad(X, (0, len(X) - 1)), (len(X) - 1) * 4) * 2
    return np.interp(np.arange(int(len(x) / LOWER)) * LOWER * 2, np.arange(len(big)), big)
def trim(x):
    e = np.sqrt(np.convolve(x * x, np.ones(240) / 240, 'same')); on = np.nonzero(e > .004 * e.max())[0]; x = x[max(0, on[0] - 240):on[-1] + 960].copy()
    a, b = min(120, len(x) // 4), min(960, len(x) // 3); x[:a] *= np.linspace(0, 1, a); x[-b:] *= np.linspace(1, 0, b); return x
def master(x):  # less rumble, more chest and bite, and evenly loud, so it cuts through music on a phone's speaker
    n = int(2 ** np.ceil(np.log2(len(x) + 4096))); f = np.maximum(np.fft.rfftfreq(n, 1 / RATE), 1); bell = lambda c, w, db: 10 ** (db / 20 * np.exp(-.5 * (np.log2(f / c) / w) ** 2))
    x = np.fft.irfft(np.fft.rfft(x, n) * bell(130, .7, 3) * bell(420, .6, -2.5) * bell(2800, .6, 3) / (1 + (60 / f) ** 6), n)[:len(x)]
    e = np.sqrt(np.convolve(x * x, np.ones(720) / 720, 'same')); loud = np.sqrt((x[e > .25 * e.max()] ** 2).mean()); x, e = x / loud * .2, e / loud * .2
    g = np.convolve(np.minimum(1, (np.maximum(e, 1e-4) / .2) ** -.45), np.ones(480) / 480, 'same'); x = np.tanh(x * g * 1.9) / 1.05; return x * min(1, .94 / abs(x).max())

if __name__ == '__main__':
    folder, *phrases = sys.argv[1:]; vocab = json.load(open(f'{folder}/tokenizer.json'))['model']['vocab']; style = np.fromfile(f'{folder}/am_michael.bin', np.float32).reshape(-1, 1, 256); model = ort.InferenceSession(f'{folder}/model_fp16.onnx', providers=['CPUExecutionProvider'])
    raw = open(f'{HERE}/announcer.bin', 'rb').read(); n = struct.unpack('>I', raw[:4])[0]; clips = {k: raw[4 + n + a:4 + n + a + l] for k, (a, l) in json.loads(raw[4:4 + n]).items()}
    for text in phrases:
        ids = [vocab[c] for c in phonemes(text)]
        for speed in (SPEED, .98, .94, 1.01, .91):  # the small model sometimes fails on a phrase at one speed
            x = model.run(None, {'input_ids': np.array([[0, *ids, 0]], np.int64), 'style': style[len(ids)], 'speed': np.array([speed], np.float32)})[0].reshape(-1).astype(np.float64)
            if np.isfinite(x).all() and abs(x).max() > .05: break
        else: sys.exit(f'No sound for "{text}"')
        pcm = (np.clip(master(trim(lower(x))), -1, 1) * 32767).astype('<i2').tobytes()
        clips[key(text)] = subprocess.run(['lame', '--quiet', '-r', '-s', '24', '--signed', '--little-endian', '--bitwidth', '16', '-t', '-m', 'm', '-b', '32', '-q', '0', '--resample', '24', '--lowpass', '11', '-', '-'], input=pcm, check=True, capture_output=True).stdout
    index, at = {}, 0
    for k, m in clips.items(): index[k] = [at, len(m)]; at += len(m)
    head = json.dumps(index, separators=(',', ':')).encode(); open(f'{HERE}/announcer.bin', 'wb').write(struct.pack('>I', len(head)) + head + b''.join(clips.values())); print(len(clips), 'recordings')
