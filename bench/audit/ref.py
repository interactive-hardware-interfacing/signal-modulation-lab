"""Independent reference for the Signals & Modulation Lab audit (needs NumPy and SciPy).

Run from the repo root:  node bench/audit/dump.mjs > bench/audit/lab.json && python3 bench/audit/ref.py

Recomputes, from textbook definitions with NumPy/SciPy and none of the lab's code, the numbers
the lab dumped in lab.json, and prints a table of agreements and discrepancies.
"""
import json, sys
import numpy as np
from scipy import signal, special, stats, integrate

import os
lab = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lab.json')))
rng = np.random.default_rng(2026)
rows = []  # (area, case, lab, ref, verdict)


def rec(area, case, labv, refv, ok, note=''):
    rows.append((area, case, labv, refv, 'ok' if ok else 'CHECK', note))


Q = lambda x: 0.5 * special.erfc(x / np.sqrt(2))

# ---------------------------------------------------------------- 1. analog modulation
def tones(kind, fm):
    if kind == 'two-tone':
        return [(fm, .5), (2.5 * fm, .5)]
    if kind == 'square':
        return [(h * fm, 4 / np.pi * (1 if h % 4 == 1 else -1) / h / 1.18) for h in (1, 3, 5, 7)]
    return [(fm, 1.0)]


for case in lab['analog']:
    sch, k, kind, fm, fc = case['scheme'], case['k'], case['kind'], case['fm'], case['fc']
    T = 2 / fm
    N = 1 << 16
    fs = N / T
    t = np.arange(N) / fs
    tn = tones(kind, fm)
    m = sum(a * np.cos(2 * np.pi * f * t) for f, a in tn)
    wc = 2 * np.pi * fc * t
    if sch == 'AM':
        s = (1 + k * m) * np.cos(wc)
    elif sch == 'DSB-SC':
        s = m * np.cos(wc)
    elif sch == 'SSB':
        mh = np.imag(signal.hilbert(m))           # Hilbert transform, numerically
        s = m * np.cos(wc) - mh * np.sin(wc)      # upper sideband
    elif sch == 'FM':
        # phase from a numerical integral of m (cumulative trapezoid, mean removed)
        integ = integrate.cumulative_trapezoid(m, t, initial=0)
        integ -= integ.mean()
        s = np.cos(wc + 2 * np.pi * k * fm * integ)
    else:
        s = np.cos(wc + k * m)
    X = np.fft.rfft(s) / N
    amp = 2 * np.abs(X); amp[0] /= 2
    f = np.fft.rfftfreq(N, 1 / fs)
    keep = amp > 1e-3
    ref_lines = dict(zip(np.round(f[keep], 3), amp[keep]))
    lab_lines = {round(a, 3): b for a, b in case['lines']}
    worst = 0.0
    for fk in set(ref_lines) | set(lab_lines):
        worst = max(worst, abs(ref_lines.get(fk, 0) - lab_lines.get(fk, 0)))
    tag = f'{sch} k={k} {kind}'
    rec('analog lines', tag, f'{len(lab_lines)} lines', f'{len(ref_lines)} lines, max |Δamp| {worst:.1e}', worst < 2e-3)
    # occupied bandwidth (98% of power), from the reference lines
    P = amp[keep] ** 2
    order = np.argsort(np.abs(f[keep] - fc))
    acc = np.cumsum(P[order])
    half = abs(f[keep][order][np.searchsorted(acc, 0.98 * P.sum() - 1e-12)] - fc)
    occ = half if sch == 'SSB' else 2 * half
    rec('analog 98% BW', tag, case['occ98'], occ, abs(occ - case['occ98']) < 1e-6 * fm + 1e-9)
    # rule bandwidth: for PM, the true peak deviation from the numerical phase derivative
    if sch == 'PM':
        dev = np.max(np.abs(np.gradient(k * m, t))) / (2 * np.pi)
        W = max(fq for fq, _ in tn)
        carson = 2 * (dev + W)
        rec('Carson (PM)', tag, case['rule'], round(carson, 1), abs(carson - case['rule']) / carson < 0.01,
            'lab uses k_p·Σ|a_i|f_i, an upper bound on the peak deviation' if abs(carson - case['rule']) / carson >= 0.01 else '')
    if sch == 'AM':
        Pm = sum(a * a / 2 for _, a in tn)
        # sideband power fraction from the reference spectrum itself
        car = amp[np.argmin(np.abs(f - fc))] ** 2
        frac = 1 - car / (amp ** 2).sum()
        rec('AM efficiency', tag, case['sbf'], frac, abs(frac - case['sbf']) < 1e-4)

# FM with a sine message: Bessel check, independent of the FFT
for case in lab['analog']:
    if case['scheme'] == 'FM' and case['kind'] == 'sine':
        b = case['k']
        lab_lines = {round(a, 3): v for a, v in case['lines']}
        worst = max(abs(lab_lines.get(round(case['fc'] + n * case['fm'], 3), 0) - abs(special.jv(n, b))) for n in range(-15, 16)
                    if abs(special.jv(n, b)) > 1e-3)
        rec('FM Bessel', f'β={b}', '|J_n| lines', f'max |Δ| {worst:.1e}', worst < 1e-9)

# ---------------------------------------------------------------- 2. demodulation output SNR
def sim_link(scheme, mu, rx, snr_db, seed, fm=1000, fc=20000, fs=256000, N=16384, B=8000):
    r_ = np.random.default_rng(seed)
    t = np.arange(N) / fs
    m = np.cos(2 * np.pi * fm * t)
    wc = 2 * np.pi * fc * t
    if scheme == 'AM':
        s = (1 + mu * m) * np.cos(wc); Ps = (1 + mu * mu * 0.5) / 2
    elif scheme == 'DSB-SC':
        s = m * np.cos(wc); Ps = 0.25
    else:
        s = np.cos(wc + 2 * np.pi * fm * t); Ps = 0.5
    N0 = Ps / (2 * B * 10 ** (snr_db / 10))   # SNR quoted in 2B
    r = s + r_.normal(0, np.sqrt(N0 / 2 * fs), N)
    F = np.fft.fftfreq(N, 1 / fs)
    R = np.fft.fft(r)
    lo, hi = (fc, fc + B) if scheme == 'SSB' else (fc - B, fc + B)
    R[(np.abs(F) < lo) | (np.abs(F) > hi)] = 0
    rf = np.real(np.fft.ifft(R))
    det = 2 * rf * np.cos(wc) if rx == 'coherent' else np.abs(signal.hilbert(rf))  # a true envelope here
    D = np.fft.fft(det); D[np.abs(F) > B] = 0
    y = np.real(np.fft.ifft(D)); y -= y.mean()
    g = (y @ m) / (m @ m)
    err = y - g * m
    return 10 * np.log10((g * g * (m @ m)) / (err @ err))


for case in lab['demod']:
    sims = [sim_link(case['scheme'], case['mu'], case['rx'], case['snr'], s) for s in range(1, 9)]
    ref = np.mean(sims)
    tag = f"{case['scheme']} {case['rx']} SNR {case['snr']} dB (in 2B)"
    ok = abs(ref - case['sim']) < 0.6
    rec('demod output SNR (sim)', tag, round(case['sim'], 2), round(ref, 2), ok)
    if case['rx'] == 'coherent':
        rec('demod output SNR vs theory', tag, round(case['theory'], 2), round(ref, 2), abs(ref - case['theory']) < 0.6)

# ---------------------------------------------------------------- 3. BER: Monte Carlo from scratch
def gray(n):
    return n ^ (n >> 1)


def pam_gray_levels(L):
    # level index i (0..L-1, amplitude 2i-L+1) carries Gray bits gray(i)
    return np.array([2 * i - L + 1 for i in range(L)], float), [gray(i) for i in range(L)]


def mc_ber(scheme, ebn0_db, nbits=1_200_000):
    x = 10 ** (ebn0_db / 10)
    if scheme in ('BPSK',):
        b = rng.integers(0, 2, nbits); s = 2 * b - 1.0
        r = s + rng.normal(0, np.sqrt(1 / (2 * x)), nbits)
        return np.mean((r > 0) != b)
    if scheme in ('QPSK', 'O-QPSK'):  # offset does not change the BER on an AWGN channel
        return mc_ber('BPSK', ebn0_db, nbits)
    if scheme.endswith('QAM'):
        M = int(scheme.split('-')[0]); L = int(np.sqrt(M)); kb = int(np.log2(L))
        lev, gcode = pam_gray_levels(L)
        Es = 2 * np.mean(lev ** 2); Eb = Es / (2 * kb)
        n = nbits // (2 * kb)
        errs = 0
        for _ in range(2):  # I and Q are independent PAMs
            idx = rng.integers(0, L, n)
            r = lev[idx] + rng.normal(0, np.sqrt(Eb / x / 2), n)
            dec = np.clip(np.round((r + L - 1) / 2), 0, L - 1).astype(int)
            gx = np.array(gcode)[idx] ^ np.array(gcode)[dec]
            errs += sum(((gx >> j) & 1).sum() for j in range(kb))
        return errs / (2 * n * kb)
    if scheme == '8-PSK':
        n = nbits // 3
        idx = rng.integers(0, 8, n)
        ph = 2 * np.pi * idx / 8
        sym = np.exp(1j * ph)
        Eb = 1 / 3
        r = sym + (rng.normal(0, 1, n) + 1j * rng.normal(0, 1, n)) * np.sqrt(Eb / x / 2)
        dec = np.round(np.angle(r) / (2 * np.pi / 8)).astype(int) % 8
        gx = np.array([gray(i) for i in range(8)])
        d = gx[idx] ^ gx[dec]
        return sum(((d >> j) & 1).sum() for j in range(3)) / (3 * n)
    if scheme == 'OOK':
        b = rng.integers(0, 2, nbits)
        A = np.sqrt(2.0)          # average energy per bit 1
        r = A * b + rng.normal(0, np.sqrt(1 / (2 * x)), nbits)
        return np.mean((r > A / 2) != b)
    if scheme == '4-ASK':
        n = nbits // 2
        idx = rng.integers(0, 4, n); d = 1.0
        lev = d * np.arange(4)
        Eb = np.mean(lev ** 2) / 2
        r = lev[idx] + rng.normal(0, np.sqrt(Eb / x / 2), n)
        dec = np.clip(np.round(r / d), 0, 3).astype(int)
        gx = np.array([gray(i) for i in range(4)])
        dd = gx[idx] ^ gx[dec]
        return sum(((dd >> j) & 1).sum() for j in range(2)) / (2 * n)
    if scheme == 'DBPSK':
        b = rng.integers(0, 2, nbits)
        ph = np.pi * np.cumsum(np.concatenate([[0], b]))
        r = np.exp(1j * ph) + (rng.normal(0, 1, nbits + 1) + 1j * rng.normal(0, 1, nbits + 1)) * np.sqrt(1 / x / 2)
        z = r[1:] * np.conj(r[:-1])
        return np.mean((z.real < 0) != b)
    if scheme == 'π/4-DQPSK':
        n = nbits // 2
        dib = rng.integers(0, 4, n)                    # 2 bits: b1 b0
        # Gray: 00 → +45°, 01 → +135°, 11 → −135°, 10 → −45°
        dphi = np.array([np.pi / 4, 3 * np.pi / 4, -np.pi / 4, -3 * np.pi / 4])[dib]
        ph = np.cumsum(np.concatenate([[0], dphi]))
        Eb = 0.5
        r = np.exp(1j * ph) + (rng.normal(0, 1, n + 1) + 1j * rng.normal(0, 1, n + 1)) * np.sqrt(Eb / x / 2)
        z = r[1:] * np.conj(r[:-1]) * np.exp(-1j * 0)
        # decide the nearest of the four phase changes, then map back
        k = np.round((np.angle(z) - np.pi / 4) / (np.pi / 2)).astype(int) % 4   # 0:+45 1:+135 2:-135 3:-45
        dec = np.array([0, 1, 3, 2])[k]
        d = dib ^ dec
        return (((d >> 0) & 1).sum() + ((d >> 1) & 1).sum()) / (2 * n)
    raise ValueError(scheme)


def exact_ber(scheme, ebn0_db):
    x = 10 ** (ebn0_db / 10)
    if scheme in ('BPSK', 'QPSK', 'O-QPSK'):
        return Q(np.sqrt(2 * x))
    if scheme == 'DBPSK':
        return 0.5 * np.exp(-x)
    if scheme == 'π/4-DQPSK':
        a = np.sqrt(2 * x * (1 - 1 / np.sqrt(2))); b = np.sqrt(2 * x * (1 + 1 / np.sqrt(2)))
        q1 = stats.ncx2.sf(b * b, 2, a * a)            # Marcum Q1(a, b)
        return q1 - 0.5 * special.i0(a * b) * np.exp(-(a * a + b * b) / 2)
    if scheme == 'OOK':
        return Q(np.sqrt(x))
    if scheme.endswith('QAM'):  # exact square M-QAM, Gray (Cho & Yoon 2002)
        M = int(scheme.split('-')[0]); sM = int(np.sqrt(M)); kq = np.log2(M)
        tot = 0.0
        for kk in range(1, int(np.log2(sM)) + 1):
            s = 0.0
            for i in range(0, int((1 - 2 ** (-kk)) * sM)):
                w = (-1) ** (int(i * 2 ** (kk - 1) / sM)) * (2 ** (kk - 1) - int(i * 2 ** (kk - 1) / sM + 0.5))
                s += w * 2 * Q((2 * i + 1) * np.sqrt(3 * kq * x / (M - 1)))
            tot += s / sM
        return tot / np.log2(sM)
    return None


ebs = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20]
ber_report = []
for sch, curve in lab['ber'].items():
    for eb, labv in zip(ebs, curve):
        if labv < 2e-5 or labv > 0.3:
            continue
        mc = mc_ber(sch, eb)
        ex = exact_ber(sch, eb)
        ref = ex if ex is not None else mc
        rel = (labv - ref) / ref if ref > 0 else 0
        ok = abs(rel) < (0.02 if ex is not None and sch not in ('16-QAM', '64-QAM', '256-QAM') else 0.12)
        ber_report.append((sch, eb, labv, mc, ex, rel))
        rec('BER theory', f'{sch} at {eb} dB', f'{labv:.3e}', f'MC {mc:.3e}' + (f', exact {ex:.3e}' if ex is not None else ''), ok,
            f'lab {100 * rel:+.1f}% vs {"exact" if ex is not None else "Monte Carlo"}')

# ---------------------------------------------------------------- 4. GFSK Gaussian filter bandwidth
for g in lab['gfsk']:
    h = np.array(g['taps']); spb = g['spb']
    w, H = signal.freqz(h, worN=1 << 16)
    H = np.abs(H) / np.abs(H[0])
    f3 = w[np.argmin(np.abs(H - 1 / np.sqrt(2)))] / (2 * np.pi)  # cycles / sample
    BT = f3 * spb
    rec('GFSK filter', f"BT {g['BT']}", g['BT'], round(BT, 4), abs(BT - g['BT']) < 0.005, '−3 dB bandwidth × bit time')

# ---------------------------------------------------------------- 5. sampling
for f0, fs, fa, z in lab['alias']:
    ref = abs(((f0 + fs / 2) % fs) - fs / 2)
    zone = int(f0 // (fs / 2)) + 1
    rec('alias', f'{f0} at fs {fs}', (fa, z), (ref, zone), abs(ref - fa) < 1e-12 and zone == z,
        'f exactly on a zone edge' if f0 % (fs / 2) == 0 else '')
for w, vals in lab['windows'].items():
    if w == 'rect':
        continue
    sym = signal.windows.get_window(w, 16, fftbins=False)
    per = signal.windows.get_window(w, 16, fftbins=True)
    v = np.array(vals)
    which = 'symmetric' if np.allclose(v, sym, atol=1e-6) else 'periodic' if np.allclose(v, per, atol=1e-6) else 'neither'
    rec('window', w, which, 'periodic expected for spectral analysis', which == 'periodic', 'symmetric (MATLAB hann(N)) vs periodic (scipy default, hann(N,"periodic"))')

# ---------------------------------------------------------------- 6. DFT
X = np.fft.fft(np.array(lab['dft']['x']))
err = np.max(np.abs(X - (np.array(lab['dft']['re']) + 1j * np.array(lab['dft']['im']))))
rec('DFT', 'square, N = 16', 'lab dft()', f'numpy fft, max |Δ| {err:.1e}', err < 1e-9)

# ---------------------------------------------------------------- 7. OFDM BER
def noisy_preamble_qpsk(ebn0_db, n=3_000_000):
    """QPSK on a flat subcarrier, zero-forcing with H estimated from one known unit-energy symbol."""
    x = 10 ** (ebn0_db / 10); s2 = (0.5 / x) / 2
    cn = lambda: rng.normal(0, np.sqrt(s2), n) + 1j * rng.normal(0, np.sqrt(s2), n)
    P = (1 + 1j) / np.sqrt(2)
    Hh = 1 + cn() / P
    b = rng.integers(0, 2, (2, n)); X = ((2 * b[0] - 1) + 1j * (2 * b[1] - 1)) / np.sqrt(2)
    Z = (X + cn()) / Hh
    return (np.mean((Z.real > 0) != b[0]) + np.mean((Z.imag > 0) != b[1])) / 2


def agrees(per, p):
    """per = [[errors, bits] per seed]. Batch means: the seeds are independent even when the bits in
    one frame are not (they share one channel estimate). Allow 3.5 standard errors."""
    r = np.array([e / n for e, n in per])
    se = r.std(ddof=1) / np.sqrt(len(r))
    return abs(r.mean() - p) <= 3.5 * se + 1e-6, r.mean(), se


for o in lab['ofdm']:
    th = Q(np.sqrt(2 * 10 ** (o['eb'] / 10)))
    ok, m, se = agrees(o['ideal'], th)
    rec('OFDM ideal EQ', f"QPSK {o['eb']} dB", f"{m:.3e} ± {se:.1e}", f'theory {th:.3e}', ok)
    ref = noisy_preamble_qpsk(o['eb'])
    ok, m, se = agrees(o['est'], ref)
    rec('OFDM estimated EQ', f"QPSK {o['eb']} dB", f"{m:.3e} ± {se:.1e}", f'independent sim {ref:.3e}', ok)

# ---------------------------------------------------------------- 8. LoRa SER
def lora_ser(SF, snr_db, n):
    M = 1 << SF
    k = np.arange(M)
    base = np.exp(1j * 2 * np.pi * (k * k / (2 * M) - k / 2))
    sym = rng.integers(0, M, n)
    tx = base[None, :] * np.exp(1j * 2 * np.pi * sym[:, None] * k[None, :] / M)
    sig = np.sqrt(1 / (2 * 10 ** (snr_db / 10)))
    rx = tx + sig * (rng.normal(size=tx.shape) + 1j * rng.normal(size=tx.shape))
    d = np.fft.fft(rx * np.conj(base)[None, :], axis=1)
    return np.mean(np.argmax(np.abs(d), axis=1) != sym)


for SF, pts in lab['lora'].items():
    SF = int(SF)
    for snr, ser in pts:
        if ser in (0,) and snr > -8:
            continue
        n = 3000 if SF <= 8 else 1200
        ref = lora_ser(SF, snr, n)
        nlab = 80 if SF >= 10 else 120
        sd = np.sqrt(max(ref * (1 - ref), 1 / nlab) / nlab)
        rec('LoRa SER', f'SF{SF} {snr} dB', ser, round(ref, 4), abs(ser - ref) < 3.5 * sd + 0.01,
            f'lab table from {nlab} symbols')

# ---------------------------------------------------------------- 9. DSSS approximation
for e, j, n, v in lab['dsss']:
    ref = Q(np.sqrt(2 / (1 / 10 ** (e / 10) + 10 ** (j / 10) / n)))
    rec('DSSS approx', f'Eb/N0 {e}, J/S {j}, Nc {n}', f'{v:.3e}', f'{ref:.3e}', abs(v - ref) / ref < 1e-6)

# ---------------------------------------------------------------- 10. time-frequency pairs by integration
pulses = {
    'rect': lambda t: 1.0 if abs(t) < .5 else 0.0,
    'tri': lambda t: max(0.0, 1 - abs(t)),
    'gauss': lambda t: np.exp(-np.pi * t * t),
    'exp': lambda t: np.exp(-t) if t > 0 else 0.0,
}
lims = {'rect': (-.5, .5), 'tri': (-1, 1), 'gauss': (-6, 6), 'exp': (0, 60)}
for row in lab['tf']:
    if row['id'] not in pulses:
        continue
    worst = 0
    for f, (re_, im_) in zip([0, 0.3, 0.75, 1.6], row['X']):
        a, b = lims[row['id']]
        R = integrate.quad(lambda t: pulses[row['id']](t) * np.cos(2 * np.pi * f * t), a, b, limit=400)[0]
        I = integrate.quad(lambda t: -pulses[row['id']](t) * np.sin(2 * np.pi * f * t), a, b, limit=400)[0]
        worst = max(worst, abs(R - re_), abs(I - im_))
    rec('Fourier pair', row['id'], 'closed form', f'quad, max |Δ| {worst:.1e}', worst < 1e-6)

# ---------------------------------------------------------------- 11. superheterodyne receiver
# Built from the block diagram: the antenna signal summed in the time domain, the preselector as
# a resonator response on the FFT, a real mixer, the IF filter, scipy's Hilbert envelope.
def superhet_ref(c, only=None):
    fs, N = 16_384_000, 1 << 17
    t = np.arange(N) / fs
    x = np.zeros(N)
    for i, st in enumerate(c['stations']):
        if only is not None and i != only:
            continue
        m = sum(a * np.cos(2 * np.pi * f * t) for f, a in st['tones'])
        x += st['A'] * (1 + m) * np.cos(2 * np.pi * st['f'] * t)
    f = np.fft.rfftfreq(N, 1 / fs)
    X = np.fft.rfft(x)
    with np.errstate(divide='ignore', invalid='ignore'):
        Hp = 1 / (1 + 1j * c['Q'] * (f / c['dial'] - c['dial'] / f))
    Hp[0] = 0
    xp = np.fft.irfft(X * Hp, N)
    y = xp * np.cos(2 * np.pi * c['fLO'] * t)
    Y = np.fft.rfft(y)
    u = (f - c['fIF']) / (c['ifBw'] / 2)
    Hif = (np.abs(u) <= 1 + 1e-9).astype(float) if c['ifShape'] == 'ideal' else 1 / np.sqrt(1 + u ** 8)
    yif = np.fft.irfft(Y * Hif, N)
    env = np.abs(signal.hilbert(yif))
    E = np.fft.rfft(env)
    E[0] = 0
    E[f > c['ifBw'] / 2 + 1e-9] = 0
    audio = np.fft.irfft(E, N)
    return np.mean(yif ** 2), audio


for c in lab['superhet']:
    tag = f"{c['preset']} {c['dial']/1e3:.0f} kHz, IF {c['fIF']/1e3:g}, LO {c['side']}, Q {c['Q']}, {c['ifShape']} {c['ifBw']/1e3:g} kHz"
    worst = 0
    for i, p_lab in enumerate(c['powerIF']):
        p_ref, _ = superhet_ref(c, only=i)
        if max(p_lab, p_ref) > 1e-12:
            worst = max(worst, abs(10 * np.log10(max(p_lab, 1e-300) / max(p_ref, 1e-300))))
    rec('superhet IF power per station', tag, f"{len(c['powerIF'])} stations", f'max |Δ| {worst:.2e} dB', worst < 1e-3)
    _, audio = superhet_ref(c)
    ref = audio[::64] / (c['agcRef'] * 0.8)
    err = np.max(np.abs(ref - np.array(c['audio'])))
    rec('superhet recovered audio', tag, 'lab chain', f'max |Δ| {err:.1e} (AGC scale)', err < 1e-3)

# ---------------------------------------------------------------- report
w = max(len(r[1]) for r in rows)
bad = [r for r in rows if r[4] != 'ok']
areas = {}
for r in rows:
    areas.setdefault(r[0], [0, 0])
    areas[r[0]][0] += 1
    areas[r[0]][1] += r[4] == 'ok'
for a, (n, okc) in areas.items():
    print(f'{a:28s} {okc}/{n} agree')
print('\nTO CHECK:')
for r in bad:
    print(f'  [{r[0]}] {r[1]}: lab {r[2]}  ref {r[3]}  {r[5]}')
print('\nBER detail (lab theory vs reference):')
for sch, eb, labv, mc, ex, rel in ber_report:
    if sch in ('8-PSK', '16-QAM', '64-QAM', '256-QAM', '4-ASK'):
        print(f'  {sch:8s} {eb:2d} dB  lab {labv:.3e}  MC {mc:.3e}  exact {ex if ex is None else f"{ex:.3e}"}  ({100*rel:+.1f}%)')
