// Source-executed state/geometry checks for the XR-only background selector.
// Real WebGL and mocked headset lifecycle are covered separately by the browser suite.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../test/garden/index.html'), 'utf8');
function driver({ ar = false, supported = true, alpha = true, active = true, shaderFailure = false } = {}) {
  const nodes = Object.create(null);
  const calls = [];
  const context = {
    xrActive: active,
    session: active ? { environmentBlendMode: ar ? 'alpha-blend' : 'opaque' } : null,
    gl: { getContextAttributes: () => ({ alpha }) },
    latestValidViews: true, latestPresentedChallenge: {seed: 1}, latestPresentedPlayable: true, stageTick: 100,
    $: id => nodes[id] ||= { setAttribute(k, v) { this[k] = v; } },
    syncBackdropControls: () => {}, requestPanorama: () => {},
    alphaBlendSafe: (s, gl) => s.environmentBlendMode === 'alpha-blend' && gl.getContextAttributes().alpha === true,
  };
  const start = source.indexOf('const BACKDROPS='), end = source.indexOf('const xrReady=', start);
  if (start < 0 || end < 0) throw new Error('Selector source not found');
  vm.createContext(context);
  vm.runInContext(source.slice(start, end) + `
    xrBlend=${ar};arSupported=${supported};
    function setupBackdropGL(v) { calls.push(v); if(shaderFailure)throw Error('shader'); backdropProgram={ok:true};backdropBuffer={ok:true}; }
    globalThis.driver={action:xrBackdropAction, choose:xrChooseBackdrop, state:()=>({backdrop,backdropMenuOpen,backdropMenuHint,latestValidViews,latestPresentedChallenge,latestPresentedPlayable,stageTick}), presented:()=>{latestValidViews=true;latestPresentedPlayable=true;stageTick=100}};
  `, Object.assign(context, { calls, shaderFailure }));
  return { ...context.driver, calls, nodes };
}
describe('Garden in-headset background selector', () => {
  test('outside XR never consumes a board interaction', () => {
    expect(driver({active:false}).action(500,110)).toBe(false);
  });
  test('header opens only from its own hit region and invalidates stale presentation', () => {
    const d = driver();
    expect(d.action(120,260)).toBe(false);
    expect(d.action(500,110)).toBe(true);
    expect(d.state()).toMatchObject({backdropMenuOpen:true,latestValidViews:false,latestPresentedChallenge:null,latestPresentedPlayable:false,stageTick:null});
    expect(d.action(120,260)).toBe(true);
    expect(d.state()).toMatchObject({backdrop:'black',backdropMenuOpen:true});
  });
  test('VR chooses every opaque backdrop without compiling more than once', () => {
    const d = driver();
    for (const [name,x] of [['landscape',222],['space',342],['aurora',462],['black',102]]) {
      d.action(500,110); d.presented(); expect(d.action(x,74)).toBe(true);
      expect(d.state()).toMatchObject({backdrop:name,backdropMenuOpen:false});
      expect(d.nodes.gardenBoard['data-backdrop']).toBe(name);
    }
    expect(d.calls).toEqual(['landscape']);
  });
  test('opaque VR never pretends to become transparent AR', () => {
    const d = driver();d.action(500,110);d.presented();d.action(582,74);
    expect(d.state()).toMatchObject({backdrop:'black',backdropMenuOpen:true});
    expect(d.state().backdropMenuHint).toContain('Stop, choose Passthrough');
    d.action(605,37);expect(d.state().backdropMenuOpen).toBe(false);
    const noAR = driver({supported:false});noAR.action(500,110);noAR.action(582,74);
    expect(noAR.state().backdropMenuHint).toContain('unavailable');
  });
  test('validated alpha AR can toggle transparent and opaque without resetting the selector', () => {
    const d = driver({ar:true});
    expect(d.choose('passthrough')).toBe(true);
    expect(d.nodes.gardenBoard['data-backdrop']).toBe('black');
    expect(d.choose('aurora')).toBe(true);
    expect(d.choose('black')).toBe(true);
    expect(d.choose('passthrough')).toBe(true);
    expect(d.state().backdrop).toBe('passthrough');
  });
  test('lost alpha capability and shader failure fail closed', () => {
    const noAlpha=driver({ar:true,alpha:false});expect(noAlpha.choose('passthrough')).toBe(false);expect(noAlpha.state().backdrop).toBe('black');
    const shader=driver({shaderFailure:true});expect(shader.choose('space')).toBe(false);expect(shader.state()).toMatchObject({backdrop:'black',backdropMenuOpen:true});
    expect(shader.state().backdropMenuHint).toContain('unavailable');
  });
});
