// js/gameplay/index.js - boots the gameplay layer (missions, street crimes, progression) on top of index.html.
// Loaded with one <script type="module"> line after the main game script; talks to the game only via window.game.
import { G, whenReady, clearSave, Audio3D, S } from './core.js';
import { Enemies, KINDS } from './enemies.js';
import { Prog, UNLOCKS } from './progression.js';
import { UI } from './ui.js';
import { Missions, MISSIONS } from './missions.js';
import { Crimes, CRIMES } from './crimes.js';
import { WebCombo } from './webcombo.js';
import { SpeedLines } from './fx.js';

whenReady(() => {
  Enemies.init();
  Prog.init(Enemies, UI);
  UI.init(Prog, () => Missions.info(), resetAll, UNLOCKS);
  Missions.init(Prog, UI);
  Crimes.init(Prog, UI, Missions);
  WebCombo.init(Prog, UI);
  const speed = new SpeedLines(); G.onLaunch = (dir, imp) => speed.fire(dir, imp);
  Enemies.hooks.ko = (e) => { Prog.st.kos++; Prog.addXP((KINDS[e.kind] || KINDS.thug).xp, null); };
  Enemies.hooks.hit = (e, move) => Prog.charge(move);

  G.onReset = () => {
    Enemies.reset(); Missions.reset(); Crimes.reset(); UI.setPaused(false);
    if (!Prog.st.seenIntro) {
      Prog.st.seenIntro = true; Prog.save();
      UI.announce('FOLLOW THE RED LIGHT', 'A crew is up to no good. Orange "!" = street crime nearby. P = progress', '#ff6a50', 'title');
    }
    Missions.nextT = 2.5;
  };
  G.update = (dt, simDt) => {
    if (G.paused) { UI.update(dt); return; }
    Audio3D.listener();
    Enemies.update(dt, simDt);
    WebCombo.update(dt, simDt); speed.update(dt);
    Missions.update(dt, simDt);
    Crimes.update(dt, simDt);
    Prog.update(simDt);
    UI.update(dt);
  };
  // if the game is already running (module loaded late), take over now
  if (G.mode && G.mode !== 'menu') G.onReset();

  // debug / test API (used by the automated playthrough)
  G.gameplay = {
    Enemies, Prog, UI, Missions, Crimes, WebCombo, MISSIONS, CRIMES, KINDS, UNLOCKS,
    assign(i, near) { if (Missions.cur) Missions.abandon(Missions.cur); Missions.cur = null; return Missions.assign(i, { near }); },
    crime(type) { if (Crimes.cur) Crimes.end(Crimes.cur, true); return !!Crimes.spawn(type); },
    state() {
      const m = Missions.cur, c = Crimes.cur;
      return { mission: m ? { id: m.def.id, state: m.state, wave: m.wave, d: Math.round(m.playerDist()), live: m.live().length, center: m.center.toArray().map(v => +v.toFixed(1)), van: m.van ? { s: m.van.state, strands: m.van.strands, x: +m.van.x.toFixed(1), z: +m.van.z.toFixed(1) } : null } : null,
        crime: c ? { type: c.type, state: c.state, d: Math.round(c.playerDist()), live: c.live().length, kos: c.kos, center: c.center.toArray().map(v => +v.toFixed(1)) } : null,
        prog: Object.assign({}, Prog.st, { focus: +Prog.focus.toFixed(2) }), free: Enemies.free(), paused: !!G.paused, timeScale: G.timeScale ?? 1,
        pinned: G.enemies.filter(e => e.hold).length, officers: Enemies.officers.filter(o => o.state !== 'idle').length };
    },
    koAll(owner) { for (const e of G.enemies) if (e.alive && e.state !== 'dead' && (!owner || e.owner === owner)) { e.hp = 1; e.hitCd = 0; G.hitEnemy(e, 'zipkick', S.a.set(Math.random() - 0.5, 0, Math.random() - 0.5), null); } },
    resetAll,
  };
});

function resetAll() {
  clearSave();
  Prog.st = { xp: 0, level: 1, mission: 0, heat: 0, crimes: 0, kos: 0, bestCombo: 0, missionsDone: 0, seenIntro: true };
  Prog.apply(); Prog.save();
  Enemies.reset(); Missions.reset(); Crimes.reset();
}
