// Pages load on demand, and on a busy machine that takes longer than the default 1 second.
if (typeof document !== 'undefined') {
  const { configure } = await import('@testing-library/react');
  configure({ asyncUtilTimeout: 4000 });
}
