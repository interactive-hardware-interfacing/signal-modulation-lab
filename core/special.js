// Special functions used by the theory curves and the FM spectrum checks.
// Pure numerics, no DOM: everything in core/ runs under node in the bench.

/**
 * Complementary error function, Numerical Recipes `erfcc` (Chebyshev fit).
 * Fractional error below 1.2e-7 everywhere, so BER curves stay accurate down to 1e-9.
 */
export function erfc(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 +
    t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 +
    t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}

/** Gaussian tail probability Q(z) = P(N(0,1) > z). */
export function qfunc(z) {
  return 0.5 * erfc(z / Math.SQRT2);
}

/**
 * Bessel function of the first kind, integer order, by its power series.
 * Accurate to ~1e-12 for |x| <= 20, which covers every modulation index the page offers.
 */
export function besselJ(n, x) {
  const m = Math.abs(n);
  let term = 1;
  for (let i = 1; i <= m; i++) term *= x / 2 / i;
  let sum = term;
  for (let j = 1; j < 200; j++) {
    term *= -(x * x / 4) / (j * (j + m));
    sum += term;
    if (Math.abs(term) < 1e-17 * Math.max(1, Math.abs(sum)) && j > x) break;
  }
  return n < 0 && m % 2 === 1 ? -sum : sum;
}

/**
 * In-place iterative radix-2 FFT. re and im are Float64Arrays whose length is a power of two.
 * Swaps use temporaries, not destructuring, so a transform allocates nothing. (A cached twiddle
 * table was tried and was slower: its strided reads in the early stages miss the cache, where
 * this running recurrence stays in registers.)
 */
export function fft(re, im) {
  const n = re.length;
  if (n & (n - 1)) throw new Error('fft length must be a power of two');
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, half = len >> 1;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/**
 * Band-limited interpolation of one period of a periodic signal (length a power of two) by an
 * integer factor: FFT, zero-pad the middle of the spectrum, inverse FFT. Exact for a signal with
 * nothing at or above half the sample rate; used to draw smooth carriers from coarse records.
 */
export function interpPeriodic(x, factor) {
  const n = x.length, m = n * factor, re = new Float64Array(n), im = new Float64Array(n);
  re.set(x); fft(re, im);
  const R = new Float64Array(m), I = new Float64Array(m), h = n / 2;
  for (let k = 0; k < h; k++) { R[k] = re[k]; I[k] = im[k]; }
  for (let k = h + 1; k < n; k++) { R[m - n + k] = re[k]; I[m - n + k] = im[k]; }
  R[h] = re[h] / 2; I[h] = im[h] / 2; R[m - h] = re[h] / 2; I[m - h] = im[h] / 2; // split the Nyquist bin
  // inverse FFT by conjugation
  for (let k = 0; k < m; k++) I[k] = -I[k];
  fft(R, I);
  const out = new Float64Array(m);
  for (let i = 0; i < m; i++) out[i] = R[i] / n;
  return out;
}
