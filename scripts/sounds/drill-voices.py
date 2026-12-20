"""Render the Mandarin drills offline with the extracted AISHELL-3 voice directory.

Run from the project root with sherpa-onnx, NumPy, praat-parselmouth and ffmpeg installed.
The temporary lexicon fixes neutral tones and connected speech before synthesis.
"""

import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unicodedata

import numpy as np
import parselmouth
from parselmouth.praat import call
import sherpa_onnx as sherpa

MODEL = Path(sys.argv[1])
OUT = Path("public/pronunciation")
OUT.mkdir(exist_ok=True)
SPEAKERS = {
    row["id"]: row
    for row in json.loads(Path("src/features/words/practiceSpeakers.json").read_text())
}
tokens = {line.split()[0] for line in (MODEL / "tokens.txt").read_text().splitlines()}


def numbered(s, tone):
    base = "".join(
        c
        for c in unicodedata.normalize("NFD", s)
        if c == "\u0308" or not unicodedata.combining(c)
    )
    return unicodedata.normalize("NFC", base).replace("ü", "v") + str(tone)


def examples():
    source = (
        Path("src/features/speak/toneDrills.ts")
        .read_text()
        .split("system: 'cantonese',")[0]
    )
    for line in source.splitlines():
        if not line.strip().startswith("item('"):
            continue
        word, reading = re.findall(r"'([^']+)'", line)[:2]
        tones = [json.loads(t) for t in re.findall(r"\[[1-5, ]+\]", line)]
        spoken = [2, 3] if tones[0] == [3, 3] else tones[-1]
        citation = " ".join(
            numbered(s, t) for s, t in zip(reading.split(), tones[0], strict=True)
        )
        yield word, (citation, phones_for(word, citation, spoken))
    # Common words used in beginner lessons, stories, review and the dictionary.
    for word, reading in {
        "你": "ni3",
        "好": "hao3",
        "我": "wo3",
        "他": "ta1",
        "她": "ta1",
        "水": "shui3",
        "茶": "cha2",
        "中": "zhong1",
        "人": "ren2",
        "大": "da4",
        "小": "xiao3",
        "猫": "mao1",
        "狗": "gou3",
        "什么": "shen2 me5",
        "我们": "wo3 men5",
        "今天": "jin1 tian1",
        "明天": "ming2 tian1",
        "吃饭": "chi1 fan4",
        "喝茶": "he1 cha2",
        "咖啡": "ka1 fei1",
        "请问": "qing3 wen4",
        "同学": "tong2 xue2",
        "多少钱": "duo1 shao5 qian2",
        "零": "ling2",
        "一": "yi1",
        "二": "er4",
        "三": "san1",
        "五": "wu3",
        "六": "liu4",
        "九": "jiu3",
        "两": "liang3",
        "早上": "zao3 shang5",
        "星期六": "xing1 qi1 liu4",
        "走路": "zou3 lu4",
        "门口": "men2 kou3",
        "同事": "tong2 shi4",
        "上班": "shang4 ban1",
        "下班": "xia4 ban1",
        "开会": "kai1 hui4",
        "早饭": "zao3 fan4",
        "学生": "xue2 sheng1",
        "不客气": "bu4 ke4 qi5",
        "对不起": "dui4 bu5 qi3",
        "没关系": "mei2 guan1 xi5",
        "名字": "ming2 zi5",
        "爸爸": "ba4 ba5",
        "家": "jia1",
        "儿子": "er2 zi5",
        "女儿": "nv3 er2",
        "哥哥": "ge1 ge5",
        "米饭": "mi3 fan4",
        "好吃": "hao3 chi1",
        "服务员": "fu2 wu4 yuan2",
        "公司": "gong1 si1",
        "老板": "lao3 ban3",
        "办公室": "ban4 gong1 shi4",
        "星期": "xing1 qi1",
        "周末": "zhou1 mo4",
        "现在": "xian4 zai4",
        "时间": "shi2 jian1",
        "手机": "shou3 ji1",
        "房间": "fang2 jian1",
        "医院": "yi1 yuan4",
        "起床": "qi3 chuang2",
        "回家": "hui2 jia1",
        "打电话": "da3 dian4 hua4",
        "汉语": "han4 yu3",
        "中文": "zhong1 wen2",
        "叫": "jiao4",
        "这": "zhe4",
        "有": "you3",
        "没有": "mei2 you3",
        "几": "ji3",
        "口": "kou3",
        "吃": "chi1",
        "喝": "he1",
        "想": "xiang3",
        "要": "yao4",
        "杯": "bei1",
        "请": "qing3",
        "忙": "mang2",
        "点": "dian3",
        "累": "lei4",
        "年": "nian2",
        "月": "yue4",
        "号": "hao4",
        "日": "ri4",
        "今年": "jin1 nian2",
        "明年": "ming2 nian2",
        "上午": "shang4 wu3",
        "中午": "zhong1 wu3",
        "下午": "xia4 wu3",
        "晚上": "wan3 shang5",
        "半": "ban4",
        "什么时候": "shen2 me5 shi2 hou5",
        "放假": "fang4 jia4",
        "休息": "xiu1 xi5",
        "睡觉": "shui4 jiao4",
        "洗澡": "xi3 zao3",
        "商店": "shang1 dian4",
        "银行": "yin2 hang2",
        "桌子": "zhuo1 zi5",
        "椅子": "yi3 zi5",
        "英语": "ying1 yu3",
        "游泳": "you2 yong3",
        "跳舞": "tiao4 wu3",
    }.items():
        tones = {"不客气": "245", "老板": "23", "洗澡": "23"}.get(
            word, [int(s[-1]) for s in reading.split()]
        )
        yield word, (reading, phones_for(word, reading, map(int, tones)))

    # Match beginner story lines and grammar examples verbatim, with spoken
    # tones where they differ from the citation pinyin shown to the learner.
    for line, reading, spoken in (
        ("你叫什么名字？", "ni3 jiao4 shen2 me5 ming2 zi5", None),
        ("你是老师吗？", "ni3 shi4 lao3 shi1 ma5", None),
        ("我是学生。", "wo3 shi4 xue2 sheng1", None),
        ("她是老师吗？", "ta1 shi4 lao3 shi1 ma5", None),
        ("我们是朋友。", "wo3 men5 shi4 peng2 you5", None),
        ("这是我的家。", "zhe4 shi4 wo3 de5 jia1", None),
        ("他是我朋友。", "ta1 shi4 wo3 peng2 you5", None),
        ("我有两个姐姐。", "wo3 you3 liang3 ge4 jie3 jie5", "233535"),
        ("我没有哥哥。", "wo3 mei2 you3 ge1 ge5", None),
        ("我想喝茶。", "wo3 xiang3 he1 cha2", "2312"),
        ("我朋友要一杯咖啡。", "wo3 peng2 you5 yao4 yi1 bei1 ka1 fei1", "32544111"),
        ("我们要两个包子。", "wo3 men5 yao4 liang3 ge4 bao1 zi5", "3543515"),
        ("一共多少钱？", "yi1 gong4 duo1 shao5 qian2", "24152"),
        ("小红回家了。", "xiao3 hong2 hui2 jia1 le5", None),
        ("今天公司来了一个新同事。", "jin1 tian1 gong1 si1 lai2 le5 yi1 ge4 xin1 tong2 shi4", "11112525124"),
        ("我们九点开会。", "wo3 men5 jiu3 dian3 kai1 hui4", "352314"),
        ("中午我们一起吃饭。", "zhong1 wu3 wo3 men5 yi1 qi3 chi1 fan4", "12354314"),
        ("小红每天早上七点起床。", "xiao3 hong2 mei3 tian1 zao3 shang5 qi1 dian3 qi3 chuang2", "3231351232"),
        ("今天她八点半起床了！", "jin1 tian1 ta1 ba1 dian3 ban4 qi3 chuang2 le5", None),
        ("她走路去学校。", "ta1 zou3 lu4 qu4 xue2 xiao4", None),
        ("学校门口没有人。", "xue2 xiao4 men2 kou3 mei2 you3 ren2", None),
        ("里边也没有老师和学生。", "li3 bian5 ye3 mei2 you3 lao3 shi1 he2 xue2 sheng1", "3532231221"),
        ("小红给妈妈打电话。", "xiao3 hong2 gei3 ma1 ma5 da3 dian4 hua4", None),
        ("我叫小明，你呢？", "wo3 jiao4 xiao3 ming2 ni3 ne5", None),
        ("你家有几口人？", "ni3 jia1 you3 ji3 kou3 ren2", "313232"),
        ("今天几月几号？", "jin1 tian1 ji3 yue4 ji3 hao4", None),
        ("今天三月八号。", "jin1 tian1 san1 yue4 ba1 hao4", None),
        ("我的生日是五月十号。", "wo3 de5 sheng1 ri4 shi4 wu3 yue4 shi2 hao4", None),
        ("今天星期几？", "jin1 tian1 xing1 qi1 ji3", None),
        ("明天星期六。", "ming2 tian1 xing1 qi1 liu4", None),
        ("今天不是星期天。", "jin1 tian1 bu4 shi4 xing1 qi1 tian1", "1124111"),
        ("昨天星期五。", "zuo2 tian1 xing1 qi1 wu3", None),
        ("周末我休息。", "zhou1 mo4 wo3 xiu1 xi5", None),
        ("现在几点？", "xian4 zai4 ji3 dian3", "4423"),
        ("现在下午三点半。", "xian4 zai4 xia4 wu3 san1 dian3 ban4", None),
        ("早上好！", "zao3 shang5 hao3", None),
        ("你好！我叫小明。", "ni3 hao3 wo3 jiao4 xiao3 ming2", "233432"),
        ("她叫王丽。", "ta1 jiao4 wang2 li4", None),
        ("不是，她也是学生。", "bu4 shi4 ta1 ye3 shi4 xue2 sheng1", "2413421"),
        ("你呢？你叫什么名字？", "ni3 ne5 ni3 jiao4 shen2 me5 ming2 zi5", None),
        ("我家有四口人：爸爸、妈妈、姐姐和我。", "wo3 jia1 you3 si4 kou3 ren2 ba4 ba5 ma1 ma5 jie3 jie5 he2 wo3", None),
        ("爸爸是老师。", "ba4 ba5 shi4 lao3 shi1", None),
        ("妈妈是医生。", "ma1 ma5 shi4 yi1 sheng1", None),
        ("姐姐是学生。", "jie3 jie5 shi4 xue2 sheng1", None),
        ("我们有一只猫。", "wo3 men5 you3 yi1 zhi1 mao1", "353411"),
        ("他叫李明，是中国人。", "ta1 jiao4 li3 ming2 shi4 zhong1 guo2 ren2", None),
        ("老板说：“李明，这是你的电脑。”", "lao3 ban3 shuo1 li3 ming2 zhe4 shi4 ni3 de5 dian4 nao3", "23132443543"),
        ("李明很忙，可是他很高兴。", "li3 ming2 hen3 mang2 ke3 shi4 ta1 hen3 gao1 xing4", None),
        ("五点，我们下班了。", "wu3 dian3 wo3 men5 xia4 ban1 le5", "2335415"),
        ("她没洗澡，也没吃早饭。", "ta1 mei2 xi3 zao3 ye3 mei2 chi1 zao3 fan4", "122332134"),
        ("妈妈笑着说：“今天星期六！”", "ma1 ma5 xiao4 zhe5 shuo1 jin1 tian1 xing1 qi1 liu4", None),
        ("她先吃早饭，然后去睡觉。", "ta1 xian1 chi1 zao3 fan4 ran2 hou4 qu4 shui4 jiao4", None),
        ("谢谢！", "xie4 xie5", None),
    ):
        yield (
            line,
            (
                reading,
                phones_for(
                    line,
                    reading,
                    map(int, spoken or [s[-1] for s in reading.split()]),
                ),
            ),
        )


def aishell_phones(base):
    """Convert written Pinyin to the model's initial and final tokens."""
    initial = re.match(r"zh|ch|sh|[bpmfdtnlgkhjqxrzcs]", base)
    if base.startswith("y"):
        final = base[1:]
        if final.startswith("u"):
            return "^", "v" + final[1:]
        return "^", final if final.startswith("i") else "i" + final
    if base.startswith("w"):
        final = base[1:]
        return "^", final if final == "u" else "u" + final
    onset = initial[0] if initial else "^"
    final = base[initial.end() :] if initial else base
    if final == "i":
        if onset in ("z", "c", "s"):
            final = "ii"
        if onset in ("zh", "ch", "sh", "r"):
            final = "iii"
    if onset in ("j", "q", "x") and final.startswith("u"):
        final = "v" + final[1:]
    return onset, {"iu": "iou", "ui": "uei", "un": "uen"}.get(final, final)


def phones_for(word, reading, tones):
    phones = []
    han = re.findall(r"[\u3400-\u9fff]", word)
    for _, syllable, tone in zip(han, reading.split(), tones, strict=True):
        start, final = aishell_phones(syllable[:-1])
        final += str(tone)
        if start not in tokens or final not in tokens:
            raise ValueError(f"{word}: cannot encode {syllable} as {start} {final}")
        phones.extend([start, final, "#0"])
    return phones


def hz(x, sr):
    a = np.lib.stride_tricks.sliding_window_view(x, int(sr * 0.045))[:: int(sr * 0.01)]
    energy = np.mean(a * a, 1)
    a = a[energy > energy.max() * 0.04]
    n = 2 ** int(np.ceil(np.log2(a.shape[1] * 2)))
    r = np.fft.irfft(abs(np.fft.rfft(a, n=n)) ** 2)[:, : int(sr / 70)]
    r /= r[:, 0, None]
    r[:, : int(sr / 420)] = 0
    return sr / r.argmax(1)[r.max(1) > 0.39]


def intonation(x, sr, tone, sid):
    """Clarify isolated tones on the voiced part only, preserving consonants."""
    snd = parselmouth.Sound(x, sampling_frequency=sr)
    floor, ceiling = (95, 400) if SPEAKERS[sid]["gender"] == "female" else (65, 270)
    manipulation = call(snd, "To Manipulation", 0.005, floor, ceiling)
    tier = call(manipulation, "Extract pitch tier")
    count = call(tier, "Get number of points")
    if count < 18:
        return None
    times = np.array([call(tier, "Get time from index", i + 1) for i in range(count)])
    values = np.array([call(tier, "Get value at index", i + 1) for i in range(count)])
    # Speaker-specific pitch centre in Hz. Retain a little natural variation.
    centre = SPEAKERS[sid]["pitch"]
    shape = {
        1: [2, 2.1, 2, 1.9, 1.7],
        2: [-1, -1.9, -1, 1.8, 5],
        3: [0, -3.7, -5.5, -4, 0.8],
        4: [4.5, 3, 0, -4, -7],
    }[tone]
    # The quiet tail can last longer than the clearly audible vowel.
    anchors = np.linspace(*np.quantile(times, [0.06, 0.78]), 5)
    call(tier, "Remove points between", 0, snd.duration)
    for t, v in zip(times, values):
        deviation = np.clip(12 * np.log2(v / np.median(values)), -6, 6)
        delta = 0.9 * np.interp(t, anchors, shape) + 0.1 * deviation
        call(tier, "Add point", t, centre * 2 ** (delta / 12))
    call([tier, manipulation], "Replace pitch tier")
    result = call(manipulation, "Get resynthesis (overlap-add)")
    return result.values[0].astype(np.float32)


def check_audio(target, tone, sid):
    """Inspect decoded MP3, including files retained by --resume."""
    sound = parselmouth.Sound(str(target))
    peak = np.max(abs(sound.values))
    if not (0.1 < peak < 0.99 and 0.4 < sound.duration < (2.5 if tone else 9)):
        raise ValueError(f"{target}: check level or duration")
    if tone is None:
        return
    female = SPEAKERS[sid]["gender"] == "female"
    f = sound.to_pitch(
        time_step=0.005,
        pitch_floor=85 if female else 67,
        pitch_ceiling=390 if female else 245,
    ).selected_array["frequency"]
    voiced = f[f > 0]
    if len(voiced) < 24:
        raise ValueError(f"{target}: less than 120 ms of voicing")
    contour = 12 * np.log2([np.median(b) for b in np.array_split(voiced, 5)])
    contour -= contour[0]
    valid = {
        1: np.ptp(contour) < 2,
        2: contour[-1] > 2,
        3: min(contour) < -1.8 and contour[-1] - min(contour) > 1.4,
        4: contour[-1] < -3,
    }
    if not valid[tone]:
        raise ValueError(f"{target}: check tone {tone}, semitone contour {contour}")


def render(tts, word, sid):
    name = "-".join(format(ord(c), "x") for c in word)
    target = OUT / f"{name}-{sid}.mp3"
    reading, phones = words[word]
    syllables = len(phones) // 3
    tone = int(reading[-1]) if syllables == 1 else None
    target_voicing = 32 if tone else 27 * syllables
    if "--resume" in sys.argv and target.exists():
        check_audio(target, tone, sid)
        return
    candidates = []
    for i, speed in enumerate(
        (
            0.82,
            0.88,
            0.78,
            0.94,
            0.85,
            0.74,
            0.8,
            0.75,
            0.87,
            0.81,
            0.67,
            0.7,
            0.64,
            0.72,
            0.6,
            0.59,
            0.57,
            0.58,
            0.54,
            0.55,
        )
    ):
        if tone is None and len(candidates) >= 3:
            break
        last = word.rstrip("”\"")[-1]
        punctuation = last if last in "。？！" else "。" if i % 2 else ""
        audio = tts.generate(encoded[word] + punctuation, sid=sid, speed=speed)
        x = np.asarray(audio.samples, dtype=np.float32)
        sr = audio.sample_rate
        if not np.isfinite(x).all() or np.max(abs(x)) < 0.01:
            continue
        f = hz(x, sr)
        active = np.flatnonzero(abs(x) > 0.007 * np.max(abs(x)))
        if len(f) < 8 or active[-1] - active[0] < sr * (0.18 if tone else 0.4):
            continue
        score = abs(len(f) - target_voicing) / 40
        if tone:
            pitch = 12 * np.log2([np.median(b) for b in np.array_split(f, 5)])
            ideal = {
                1: [0, 0, 0, 0, 0],
                2: [0, -1, 0, 2, 4],
                3: [0, -3, -4, -3, 0],
                4: [0, -1, -4, -7, -10],
            }[tone]
            residual = pitch - ideal
            score += 0.1 * np.std(residual)
            x = intonation(x, sr, tone, sid)
            if x is None:
                continue
            measured = hz(x, sr)
            if len(measured) < 8:
                continue
            contour = 12 * np.log2([np.median(b) for b in np.array_split(measured, 5)])
            score += np.std(contour - ideal) + max(0, 18 - len(measured)) / 5
        candidates.append((score, x))
    if not candidates:
        raise ValueError((word, sid))
    for index, (_, x) in enumerate(sorted(candidates, key=lambda pair: pair[0])):
        try:
            encode(x, sr, target, tone, sid)
            return
        except ValueError:
            if index == len(candidates) - 1:
                raise


def encode(x, sr, target, tone, sid):
    # Retain consonants and quiet endings. The extra silence survives MP3 playback.
    active = np.flatnonzero(abs(x) > 0.007 * np.max(abs(x)))
    x = x[max(0, active[0] - sr // 10) : active[-1] + sr // 6]
    assert len(x) > sr * 0.24
    x *= min(0.78 / np.max(abs(x)), 0.1 / np.sqrt(np.mean(x * x)))
    x = np.pad(x, (sr // 16, sr // 7))
    temp = target.with_suffix(".tmp.mp3")
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "f32le",
            "-ar",
            str(sr),
            "-ac",
            "1",
            "-i",
            "pipe:0",
            "-ar",
            "24000",
            "-b:a",
            "64k",
            str(temp),
        ],
        input=x.tobytes(),
        check=True,
    )
    try:
        check_audio(temp, tone, sid)
        temp.replace(target)
    finally:
        temp.unlink(missing_ok=True)


words = dict(examples())
with tempfile.TemporaryDirectory() as tmp:
    vocab = Path(tmp) / "lexicon.txt"
    # Sherpa consumes one lexicon entry per character, even for two-syllable words.
    # Different occurrences of the same character may carry different tones.
    symbols = {}
    encoded = {}
    pauses = {"、": "，", "，": "，", "：": "，", "。": "。", "？": "？", "！": "！"}
    for word, (_, phones) in words.items():
        syllables = iter(tuple(phones[i : i + 3]) for i in range(0, len(phones), 3))
        text = word.rstrip("”\"").rstrip("。？！")
        encoded[word] = "".join(
            pauses[char]
            if char in pauses
            else symbols.setdefault(next(syllables), chr(0x5600 + len(symbols)))
            for char in re.findall(r"[\u3400-\u9fff、，：。？！]", text)
        )
    vocab.write_text(
        "".join(char + " " + " ".join(syl) + "\n" for syl, char in symbols.items())
    )
    vits = sherpa.OfflineTtsVitsModelConfig(
        model=str(MODEL / "model.onnx"),
        tokens=str(MODEL / "tokens.txt"),
        lexicon=str(vocab),
    )
    model = sherpa.OfflineTtsModelConfig(vits=vits, num_threads=1)
    tts = sherpa.OfflineTts(sherpa.OfflineTtsConfig(model=model, max_num_sentences=1))
    for word, (reading, phones) in words.items():
        print(word, reading, *phones, flush=True)
        for sid in SPEAKERS:
            render(tts, word, sid)
Path("src/features/words/drillReadings.json").write_text(
    json.dumps({w: r for w, (r, _) in words.items()}, ensure_ascii=False, indent=2)
    + "\n"
)
