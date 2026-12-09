// The check helper shared by every test file.
//   check(name, got, want, tol)   tol is relative; absolute when want is 0
//   check(name, got, true|false)  exact boolean
//   mark(section)                 starts a section in the output
// Run with --only <section-substring> to run part of the suite, --quiet to print failures only.

export function makeRunner(argv = process.argv.slice(2)) {
  const quiet = argv.includes('--quiet');
  const onlyAt = argv.indexOf('--only');
  const only = onlyAt >= 0 ? argv[onlyAt + 1]?.toLowerCase() : null;
  let pass = 0, fail = 0, section = '', skipping = false;
  const failures = [];
  const fmt = (v) => typeof v === 'number' ? (Math.abs(v) < 1e-3 && v !== 0 ? v.toExponential(4) : String(+v.toPrecision(6))) : String(v);

  function mark(name) {
    section = name;
    skipping = only !== null && !name.toLowerCase().includes(only);
    if (!skipping && !quiet) console.log(`\n## ${name}`);
  }

  function check(name, got, want, tol = 1e-6) {
    if (skipping) return;
    const ok = typeof want === 'boolean' ? got === want
      : Number.isFinite(got) && (want === 0 ? Math.abs(got) <= tol : Math.abs(got - want) <= tol * Math.abs(want));
    const line = `${name}: got ${fmt(got)}, want ${fmt(want)}${typeof want === 'boolean' ? '' : ` (tol ${tol})`}`;
    if (ok) { pass++; if (!quiet) console.log(`ok   ${line}`); }
    else { fail++; failures.push(`[${section}] ${line}`); console.log(`FAIL ${line}`); }
  }

  function report() {
    console.log(`\n${pass} passed, ${fail} failed`);
    if (fail) console.log(`\nFailures:\n  ${failures.join('\n  ')}`);
    return fail === 0;
  }

  return { check, mark, report, get skipping() { return skipping; } };
}
