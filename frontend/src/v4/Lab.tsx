import { Status } from "./Status";
import { useRef, useMemo, useState, useEffect, type ReactNode } from "react";
import {
  MessagesSquare,
  UsersRound,
  Gauge,
  Activity,
  Waypoints,
  Camera,
  RadioTower,
  Sunset,
  Moon,
  SunMoon,
  BrainCircuit,
  Archive,
  ArrowRight,
  Box,
  BusFront,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Download,
  Expand,
  Flame,
  Focus,
  Layers,
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Route,
  Settings2,
  Sun,
  Waves,
  X,
  Zap,
} from "lucide-react";
import {
  defaults,
  urban,
  response,
  metropolis,
  lifelines,
  stressCity,
  simulate,
  policies,
  turns,
  emptyPlan,
  links,
  type Plan,
  type Settings,
} from "./model";
import {
  options,
  settingsKeys as keys,
  districts,
  active,
  street,
} from "./planning";
import { labels, label } from "./config";
import { Command } from "./Command";
import { title, tick, type Option } from "./command.ts";
import { Waterfront } from "./Waterfront";
import { PlanPanel, DistrictPanel, StudyFile } from "./Studio";
import { Lifelines } from "./Lifelines";
import { Monitor, Inspector, Fleet, alerts, num } from "./Panels";
import { report } from "./report";
import { ArchiveView, type Study } from "./Archive";
import { outcome } from "./analysis";
import { Research, csv } from "./Research";
import { Decisions } from "./Decisions";
import { pickTraveler } from "./decision";
import "./lab.css";
import "./studio.css";
import "./console.css";
import "./decisions.css";
import { cities } from "./cities.ts";
import "./cities.css";
import "./scenes.css";
import { NetworkEditor } from "./NetworkEditor";
import "./network.css";
import { Learning } from "./Learning";
import "./learning.css";
import { Cascades } from "./Cascades";
import { describeCrisis } from "./cascade";
import "./cascades.css";
import { ScaleLab } from "./ScaleLab";
import "./scale.css";
import { Team, RoomStrip, useRoom } from "./Team";
import "./team.css";
import { Assistant } from "./Assistant";
import "./assistant.css";
import { places, condition, strideFor } from "./motion.ts";

const pages = [
  "Simulation",
  "Experiments",
  "Saved runs",
  "Command",
  "Network",
  "AI lab",
  "Cascades",
  "Scale",
  "Team",
  "Ask Relay",
];
const views = ["City view", "Road plan", "Districts", "Fleet", "Decisions"];
const press = [MapIcon, Route, LayoutGrid, BusFront, BrainCircuit];
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const prior = document.activeElement;
    dialog.current?.querySelector("button")?.focus();
    return () => {
      if (prior instanceof HTMLElement) prior.focus();
    };
  }, []);
  return (
    <div
      className="scrim7"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        ref={dialog}
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          const items = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>(
              "button:enabled, select:enabled, input:enabled, [tabindex='0']",
            ),
          ).filter((el) => el.offsetWidth);
          const idx = items.indexOf(document.activeElement as HTMLElement);
          if (
            (e.shiftKey && idx === 0) ||
            (!e.shiftKey && idx === items.length - 1)
          ) {
            e.preventDefault();
            items[e.shiftKey ? items.length - 1 : 0]?.focus();
          }
        }}
        className="modal7"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h2>
          {title}
          <button aria-label="Close dialog" onClick={close}>
            <X />
          </button>
        </h2>
        {children}
      </section>
    </div>
  );
}
export default function Lab() {
  const [last, remember] = useState<{
    before: Plan;
    after: Plan;
    description: string;
    turn: number;
  } | null>(null);
  const [cfg, set] = useState(lifelines),
    [plan, assign] = useState<Plan>(emptyPlan),
    [tab, view] = useState(0),
    [page, go] = useState(0),
    [modal, open] = useState(""),
    [menu, toggle] = useState(false),
    [focus, select] = useState(-1),
    [edge, road] = useState(0),
    [resident, trace] = useState(-1),
    [track, follow] = useState(-1),
    [t, time] = useState(4),
    [playing, play] = useState(false),
    [speed, rate] = useState(1),
    [index, choose] = useState<number>(policies.indexOf("Balanced")),
    [lighting, light] = useState(0),
    [shot, frameShot] = useState(0),
    [top, flat] = useState(false),
    [angle, rotate] = useState(15),
    [zoom, magnify] = useState(1),
    [home, recenter] = useState(0),
    [camera, lens] = useState<
      "Map" | "Drone" | "Ride" | "Tour" | "Street" | "Place"
    >("Map"),
    [layer, layers] = useState(true),
    [heat, density] = useState(false),
    [forecast, show] = useState(0),
    [alternative, compare] = useState(-1),
    [wide, expand] = useState(false);
  // Cache each policy for this scenario only. Large runs should not require
  // computing four unrelated policies while editing a closure or a dispatch.
  const replay = useMemo(() => {
    const cache = new Map<number, ReturnType<typeof simulate>>();
    return (i: number) => {
      let run = cache.get(i);
      if (!run) {
        run = simulate(cfg, policies[i], undefined, plan);
        cache.set(i, run);
      }
      return run;
    };
  }, [cfg, plan]);
  const allRuns = () => policies.map((_, i) => replay(i));
  const run = replay(index),
    f = run.frames[t],
    duration = 1100 / speed,
    policy = policies[index];
  const events = useMemo(() => alerts(run, cfg, plan), [run, cfg, plan]);
  const areas = useMemo(() => districts(run, t), [run, t]);
  const mode =
    tab === 1
      ? "Plan"
      : tab === 2
        ? "Districts"
        : tab === 4
          ? "Decision"
          : "City";
  const viewsOfCity = useMemo(() => places(cfg.city), [cfg.city]);
  const place = camera === "Place" ? viewsOfCity[shot] : undefined;
  function visit(i: number) {
    fit();
    select(-1);
    if (i >= 0) {
      frameShot(i);
      lens("Place");
    }
  }
  const study = { cfg, policy, plan, turn: t };
  const desk = useRoom(study, (s) => {
    load(s);
    remember(null);
    change(0);
    go(8);
    window.scrollTo(0, 0);
  });
  const close = () => open("");
  function seek(n: number) {
    play(false);
    time(n);
  }
  function fit() {
    flat(false);
    magnify(1);
    rotate(15);
    follow(-1);
    lens("Map");
    recenter((i) => i + 1);
  }
  function decisionResident(id: number) {
    play(false);
    trace(id);
    select(-1);
    compare(-1);
  }
  function change(i: number) {
    view(i);
    fit();
    trace(i === 4 ? pickTraveler(f) : -1);
    compare(-1);
    select(-1);
    toggle(false);
    play(false);
    if (i === 1) flat(true);
  }
  function update(next: Plan) {
    play(false);
    if (
      !run.frames[0].grid.ids.includes(edge) ||
      (edge >= links.length && !next.network?.some((e) => e.edge === edge))
    )
      road(0);
    assign(next);
  }
  function pickRoad(k: number) {
    road(k);
    play(false);
  }
  function pickArea(i: number) {
    let best = -1,
      priority = -2;
    for (const id of areas[i].ids) {
      const pos = f.positions[id],
        v = pos === -1 ? -1 : f.risk[pos];
      if (v > priority) {
        best = id;
        priority = v;
      }
    }
    play(false);
    trace(best);
  }
  function load(s: Study) {
    set(s.cfg);
    assign(s.plan);
    choose(policies.indexOf(s.policy));
    seek(s.turn);
    go(0);
    change(1);
    road(s.plan.closures[0]?.edge ?? 0);
    close();
  }
  function config(next: Settings) {
    if (!next.city || !next.infrastructure)
      next = { ...next, infrastructure: 0, backup: -1 };
    const orders = plan.orders?.filter(
      (o) =>
        o.number <=
        (o.role === "Helicopter"
          ? next.aircraft
          : o.role === "Bus"
            ? next.buses
            : o.role === "Engine"
              ? next.engines
              : next.ambulances),
    );
    if (orders && orders.length !== plan.orders?.length) {
      if (
        !confirm(
          "This fleet change removes orders for unavailable vehicles. Continue?",
        )
      )
        return false;
    }
    if (plan.crisis && !next.infrastructure) {
      if (
        !confirm(
          "Switching off linked services removes your secondary event and shared reserve. Continue?",
        )
      )
        return false;
      const { crisis, ...rest } = plan;
      assign(orders ? { ...rest, orders } : rest);
    } else if (orders && orders.length !== plan.orders?.length)
      assign({ ...plan, orders });
    play(false);
    if (tab !== 4 || resident >= next.population) trace(-1);
    compare(-1);
    if (track >= 0 || cfg.city !== next.city) fit();
    set(next);
    return true;
  }
  function useProposal(o: Option) {
    remember({ before: plan, after: o.plan, description: title(o), turn: t });
    update(o.plan);
    change(0);
    go(0);
    window.scrollTo(0, 0);
  }
  function reset() {
    set(lifelines);
    assign(emptyPlan);
    seek(0);
    choose(policies.indexOf("Balanced"));
    go(0);
    change(0);
    layers(true);
    light(0);
    show(0);
    density(false);
    rate(1);
    road(0);
    close();
  }
  function field(k: keyof Settings) {
    return (
      <label key={k}>
        {labels[k]}
        <select
          aria-label={labels[k]}
          value={cfg[k]}
          disabled={
            (k === "infrastructure" && !cfg.city) ||
            (k === "backup" && !cfg.infrastructure) ||
            (k === "dispatch" && !cfg.teams) ||
            (k === "busPolicy" &&
              !cfg.buses &&
              !cfg.ambulances &&
              !cfg.engines) ||
            (k === "cascade" && ["Flood", "Wildfire"].includes(cfg.hazard))
          }
          onChange={(e) =>
            config({
              ...cfg,
              [k]: k === "hazard" ? e.target.value : +e.target.value,
            })
          }
        >
          {options[k].map((v) => (
            <option value={v} key={v}>
              {label(k, v)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  useEffect(() => {
    if (!playing) return;
    if (t === turns) {
      play(false);
      return;
    }
    const id = setTimeout(() => time(t + 1), duration);
    return () => clearTimeout(id);
  }, [playing, t, duration]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (modal) close();
        else if (menu) toggle(false);
        else if (wide) expand(false);
        else if (camera === "Place") fit();
        else select(-1);
      }
      if (
        page ||
        modal ||
        !(e.target instanceof HTMLElement) ||
        e.target.closest("input,select,button,a,textarea")
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        if (t === turns) time(0);
        play(!playing);
      }
      if (e.key === "ArrowRight") seek(Math.min(turns, t + 1));
      if (e.key === "ArrowLeft") seek(Math.max(0, t - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, page, menu, wide, t, playing, camera]);
  const navIcons = [
    Activity,
    ChartNoAxesCombined,
    Archive,
    RadioTower,
    Waypoints,
    BrainCircuit,
    Zap,
    Gauge,
    UsersRound,
    MessagesSquare,
  ];
  const hazardIcon = {
    Compound: <Zap />,
    Flood: <Waves />,
    Wildfire: <Flame />,
    Earthquake: <Activity />,
  };
  const riding = track >= 0 ? f.responders[track] : null;
  const onMap = (n: number) => {
    if (track >= 0) fit();
    if (tab === 4) {
      trace(pickTraveler(f, n));
      compare(-1);
    }
    select(n);
    play(false);
  };
  function pickUnit(i: number) {
    seek(t);
    select(-1);
    if (track === i) fit();
    else {
      fit();
      follow(i);
      magnify(3.5);
    }
    if (innerWidth <= 1050)
      document.querySelector(".stage")?.scrollIntoView({ block: "center" });
  }
  function saveReport() {
    report(
      cfg,
      allRuns(),
      plan,
      keys.map((k) => labels[k] + " <strong>" + label(k, cfg[k]) + "</strong>"),
    );
  }
  const assigned =
    plan.team >= 0 ||
    plan.closures.length > 0 ||
    !!plan.orders?.length ||
    !!plan.network?.length ||
    !!plan.crisis;
  return (
    <main className="lab relay7">
      <header>
        <div className="brand7">
          <span>
            <Layers />
          </span>
          Relay <em>V19</em>
        </div>
        <nav className="nav7">
          {[0, 4, 6, 3, 8, 5, 7, 9, 1, 2].map((i) => {
            const p = pages[i];
            const Icon = navIcons[i];
            return (
              <button
                key={p}
                aria-pressed={page === i}
                onClick={() => {
                  go(i);
                  play(false);
                  toggle(false);
                }}
              >
                <Icon />
                {p}
              </button>
            );
          })}
        </nav>
        <div className="top7">
          <a
            href="#v3"
            onClick={(e) => {
              e.preventDefault();
              location.hash = "v3";
              location.reload();
            }}
          >
            V3 lab
          </a>
          <button
            aria-label="System status"
            title="System status"
            onClick={() => {
              play(false);
              open("System status");
            }}
          >
            <Activity />
          </button>
          <button aria-label="Reset" title="Reset simulation" onClick={reset}>
            <RotateCcw />
          </button>
          <button
            className="export7"
            onClick={() => {
              play(false);
              open("Export & import");
            }}
          >
            <Download />
            Export
            <ChevronDown />
          </button>
        </div>
      </header>
      <div className="workspace7">
        {page !== 8 && (
          <RoomStrip
            desk={desk}
            show={() => {
              go(8);
              play(false);
              toggle(false);
            }}
          />
        )}
        <div className="heading7">
          <div>
            <div className="eyebrow7">
              <MapPin />
              <label className="chooseCity9">
                <select
                  aria-label="City profile"
                  value={cfg.city}
                  onChange={(e) => config({ ...cfg, city: +e.target.value })}
                >
                  {options.city.map((i) => (
                    <option key={i} value={i}>
                      {cities[i].name}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </label>{" "}
              <i /> SYNTHETIC CITY
            </div>
            <h1>
              {
                [
                  "Evacuation studio",
                  "Routing experiments",
                  "Saved runs",
                  "Emergency command center",
                  "Street network studio",
                  "AI policy lab",
                  "Cascading failures",
                  "Population scale lab",
                  "Team command room",
                  "Research assistant",
                ][page]
              }
            </h1>
          </div>
          <div className="quick7">
            <div className="quickSelect7">
              {hazardIcon[cfg.hazard]}
              <select
                aria-label="Scenario"
                value={cfg.hazard}
                onChange={(e) =>
                  config({
                    ...cfg,
                    hazard: e.target.value as Settings["hazard"],
                  })
                }
              >
                {options.hazard.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              <ChevronDown />
            </div>
            <div className="quickSelect7">
              <Route />
              <select
                aria-label="Routing policy"
                value={index}
                onChange={(e) => {
                  play(false);
                  choose(+e.target.value);
                }}
              >
                {policies.map((p, i) => (
                  <option key={p} value={i}>
                    {p}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
            <button
              className="more"
              onClick={() => {
                play(false);
                open("Scenario settings");
              }}
            >
              <Settings2 />
              Settings
            </button>
          </div>
        </div>
        {page === 9 && (
          <Assistant
            key={JSON.stringify([cfg, policy, plan])}
            {...{ cfg, policy, plan, t, replay }}
            inspect={(c) => {
              choose(policies.indexOf(c.policy));
              seek(c.turn);
              change(c.resident === undefined ? 0 : 4);
              if (c.resident !== undefined) decisionResident(c.resident);
              if (c.node !== undefined) select(c.node);
              go(0);
              window.scrollTo(0, 0);
            }}
          />
        )}
        {page === 8 && (
          <Team
            desk={desk}
            study={study}
            run={run}
            edit={() => {
              go(0);
              change(0);
              window.scrollTo(0, 0);
            }}
          />
        )}
        {page === 7 && (
          <ScaleLab
            key={JSON.stringify([cfg, policy, plan])}
            {...{ cfg, policy, plan, run }}
          />
        )}
        {page === 6 && (
          <Cascades
            key={JSON.stringify(plan.crisis)}
            {...{ cfg, policy, plan, run, t }}
            enable={() =>
              config({ ...cfg, city: cfg.city || 1, infrastructure: 1 })
            }
            apply={(next, time) => {
              update(next);
              remember(null);
              seek(time);
              change(0);
              go(0);
              window.scrollTo(0, 0);
            }}
          />
        )}
        {page === 5 && (
          <Learning
            key={JSON.stringify([cfg, plan, policy])}
            {...{ cfg, plan, run, t, seek, policy }}
            replay={(chosen, d) => {
              config({ ...cfg, dispatch: d });
              choose(policies.indexOf(chosen));
              change(0);
              go(0);
              window.scrollTo(0, 0);
            }}
            inspect={(id) => {
              change(1);
              go(0);
              pickRoad(id);
              window.scrollTo(0, 0);
            }}
          />
        )}
        {page === 4 && (
          <NetworkEditor
            key={JSON.stringify([
              cfg,
              policy,
              plan.closures,
              plan.orders,
              plan.team,
              plan.from,
            ])}
            {...{ cfg, plan, run, policy, t, seek, update }}
            inspect={(n) => {
              change(1);
              go(0);
              pickRoad(n);
              window.scrollTo(0, 0);
            }}
          />
        )}
        {page === 3 && (
          <Command
            key={JSON.stringify([cfg, policy, plan])}
            {...{ cfg, run, t, seek, plan, policy }}
            apply={useProposal}
            inspect={(n) => {
              change(0);
              go(0);
              select(n);
              window.scrollTo(0, 0);
            }}
          />
        )}
        {page === 0 && (
          <>
            {plan.crisis && (
              <div className="current15">
                <Zap />
                <span>{describeCrisis(plan.crisis)}</span>
                <button
                  onClick={() => {
                    play(false);
                    go(3);
                  }}
                >
                  <RadioTower />
                  Coordinate response
                </button>
                <button
                  onClick={() => {
                    play(false);
                    go(6);
                  }}
                >
                  Edit cascade
                </button>
              </div>
            )}
            {last && plan === last.after && (
              <div className="applied12" role="status">
                <RadioTower />
                <span>
                  Applied from {tick(last.turn)} · {last.description}
                </span>
                <button
                  onClick={() => {
                    update(last.before);
                    remember(null);
                  }}
                >
                  Undo plan
                </button>
                <button
                  onClick={() => remember(null)}
                  aria-label="Dismiss plan notice"
                >
                  <X />
                </button>
              </div>
            )}
            <div
              className={"controlGrid " + (wide ? "full7" : "") + " tab" + tab}
            >
              <section className="scene">
                <div className="mapHeader7">
                  <nav>
                    {views.map((v, i) => {
                      const Icon = press[i];
                      return (
                        <button
                          key={v}
                          aria-pressed={tab === i}
                          onClick={() => change(i)}
                        >
                          <Icon />
                          {v}
                          {i === 1 && assigned && <i />}
                        </button>
                      );
                    })}
                  </nav>
                  <div className="maptools7">
                    <button
                      className="controls7"
                      aria-label="Layers"
                      aria-expanded={menu}
                      onClick={() => toggle(!menu)}
                    >
                      <Layers />
                      <span>Layers</span>
                      <ChevronDown />
                    </button>
                    <button
                      title={wide ? "Exit" : "Expand"}
                      aria-label={wide ? "Exit" : "Expand"}
                      onClick={() => expand(!wide)}
                    >
                      {wide ? <X /> : <Expand />}
                    </button>
                  </div>
                  {menu && (
                    <div className="layers7">
                      <h2>
                        Map layers
                        <button
                          aria-label="Close layers"
                          onClick={() => toggle(false)}
                        >
                          <X />
                        </button>
                      </h2>
                      <label>
                        <input
                          type="checkbox"
                          checked={layer}
                          onChange={() => layers(!layer)}
                        />
                        People & flow
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={heat}
                          onChange={() => density(!heat)}
                        />
                        Crowd density
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={forecast === 2}
                          onChange={() => show(forecast === 2 ? 0 : 2)}
                        />
                        Forecast +2
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={forecast === 4}
                          onChange={() => show(forecast === 4 ? 0 : 4)}
                        />
                        Forecast +4
                      </label>
                      <label>
                        Lighting
                        <select
                          aria-label="Lighting"
                          value={lighting}
                          onChange={(e) => light(+e.target.value)}
                        >
                          <option value={0}>Day to night</option>
                          <option value={1}>Day</option>
                          <option value={3}>Dusk</option>
                          <option value={2}>Night</option>
                        </select>
                      </label>
                      <label>
                        Rotate
                        <input
                          aria-label="Rotate"
                          type="range"
                          min="-45"
                          max="45"
                          value={angle}
                          onChange={(e) => rotate(+e.target.value)}
                        />
                      </label>
                    </div>
                  )}
                </div>
                <div className="stage">
                  <Waterfront
                    key={cfg.city + "-" + f.grid.spans.join("-")}
                    {...{
                      mode,
                      plan,
                      edge,
                      areas,
                      resident,
                      pickRoad,
                      pickArea,
                      alternative,
                      inspect: onMap,
                      track,
                      zoom,
                      focus: tab === 4 && resident >= 0 ? -1 : focus,
                      layer,
                      run,
                      t,
                      angle,
                      top,
                      forecast,
                      playing,
                      duration,
                      heat,
                    }}
                    reset={home}
                    select={onMap}
                    off={cfg.outage}
                    night={
                      lighting === 0
                        ? Math.min(1, Math.max(0, (t - 8) / 14))
                        : lighting === 3
                          ? 0.52
                          : lighting === 2
                            ? 1
                            : 0
                    }
                    wind={cfg.wind}
                    place={place}
                    cameraMode={camera}
                  />
                  <div className="mapBadge7">
                    <i className={playing ? "running" : ""} />
                    {playing ? "Running" : t === turns ? "Finished" : "Paused"}
                    <span />T{String(t).padStart(2, "0")}
                    {forecast ? " · Forecast +" + forecast : ""}
                  </div>
                  <div className="angle7">
                    <button
                      aria-pressed={!top && camera === "Map"}
                      onClick={() => {
                        flat(false);
                        lens("Map");
                      }}
                    >
                      <Box />
                      3D
                    </button>
                    <button
                      aria-pressed={top}
                      onClick={() => {
                        lens("Map");
                        flat(true);
                      }}
                    >
                      Top view
                    </button>
                    <button
                      aria-pressed={camera === "Drone"}
                      onClick={() => {
                        flat(false);
                        lens("Drone");
                      }}
                    >
                      Drone
                    </button>
                    {tab === 0 && (
                      <>
                        {(["Street", "Tour"] as const).map((view) => (
                          <button
                            key={view}
                            aria-pressed={camera === view}
                            title={
                              view === "Street"
                                ? "Street view at the selected junction"
                                : "Orbit the city during playback"
                            }
                            onClick={() => {
                              flat(false);
                              lens(view);
                            }}
                          >
                            {view}
                          </button>
                        ))}
                      </>
                    )}
                    {riding && (
                      <button
                        aria-pressed={camera === "Ride"}
                        onClick={() => {
                          flat(false);
                          lens("Ride");
                        }}
                      >
                        Ride
                      </button>
                    )}
                  </div>
                  {camera !== "Ride" &&
                    camera !== "Street" &&
                    camera !== "Tour" &&
                    !place && (
                      <div className="zoomnav">
                        <button
                          aria-label="Zoom in"
                          disabled={zoom >= 8}
                          onClick={() => magnify(Math.min(8, zoom + 0.5))}
                        >
                          <Plus />
                        </button>
                        <button
                          aria-label="Zoom out"
                          disabled={zoom <= 1}
                          onClick={() => magnify(Math.max(1, zoom - 0.5))}
                        >
                          <Minus />
                        </button>
                        <button aria-label="Fit" title="Fit" onClick={fit}>
                          <Focus />
                        </button>
                      </div>
                    )}
                  {tab === 0 && (
                    <div className="viewfinder10">
                      <label className="shot10">
                        <Camera />
                        <select
                          aria-label="Explore landmarks"
                          value={place ? shot : -1}
                          onChange={(e) => visit(Number(e.target.value))}
                        >
                          <option value={-1}>
                            {place ? "City overview" : "Explore city"}
                          </option>
                          {viewsOfCity.map((s, i) => (
                            <option key={s.name} value={i}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown />
                      </label>
                      {place && (
                        <>
                          <button
                            aria-label="Previous landmark"
                            onClick={() =>
                              visit(
                                (shot + viewsOfCity.length - 1) %
                                  viewsOfCity.length,
                              )
                            }
                          >
                            <ChevronLeft />
                          </button>
                          <button
                            aria-label="Next landmark"
                            onClick={() =>
                              visit((shot + 1) % viewsOfCity.length)
                            }
                          >
                            <ChevronRight />
                          </button>
                          <span className="shotStatus10">
                            {condition(place, f)}
                          </span>
                          <button
                            aria-label="Return to overview"
                            onClick={() => visit(-1)}
                          >
                            <X />
                          </button>
                        </>
                      )}
                      {!place && (
                        <span className="rain10">
                          {cfg.weather ? <CloudRain /> : <Sun />}
                          {label("weather", cfg.weather)} ·{" "}
                          {Math.round(100 * f.rainfall)}%
                        </span>
                      )}
                      {!place && (
                        <label className="light10">
                          {
                            [<SunMoon />, <Sun />, <Moon />, <Sunset />][
                              lighting
                            ]
                          }
                          <select
                            aria-label="Scene lighting"
                            value={lighting}
                            onChange={(e) => light(Number(e.target.value))}
                          >
                            <option value={0}>Auto</option>
                            <option value={1}>Day</option>
                            <option value={3}>Dusk</option>
                            <option value={2}>Night</option>
                          </select>
                          <ChevronDown />
                        </label>
                      )}
                    </div>
                  )}
                  {riding ? (
                    <button className="tracking" onClick={fit}>
                      Following {riding.role} {riding.number} · {riding.status}{" "}
                      <X />
                    </button>
                  ) : (
                    <div className="readout7" hidden={tab === 0}>
                      {tab === 1
                        ? street(edge) +
                          " · " +
                          (f.roads.find((r) => r.id === edge)?.reason ||
                            "Open") +
                          " · " +
                          plan.closures.filter((x) => active(x, t)).length +
                          " scheduled now"
                        : tab === 2
                          ? resident < 0
                            ? "Select a district"
                            : "Resident #" +
                              (resident + 1) +
                              " · " +
                              (f.positions[resident] < 0
                                ? "Sheltered"
                                : "J" + (f.positions[resident] + 1))
                          : tab === 4
                            ? resident >= 0
                              ? "Resident #" +
                                (resident + 1) +
                                " · " +
                                (f.goals[resident] >= 0
                                  ? "Site " + "ABCD"[f.goals[resident]]
                                  : f.positions[resident] < 0
                                    ? "Sheltered"
                                    : "No walking route")
                              : "Select a junction"
                            : "Select a destination for dispatch"}
                    </div>
                  )}
                </div>
                <div className="legend7">
                  {(heat
                    ? ["1–7 outside", "8–19 outside", "20+ outside"]
                    : [
                        cfg.population > 1800
                          ? "1 in " + strideFor(cfg.population) + " residents"
                          : "Residents",
                        "Slower pace",
                        "Flow",
                        "Closed",
                        "Bus",
                        "Crew",
                      ]
                  ).map((s, i) => (
                    <span key={s}>
                      <i
                        style={{
                          background: (heat
                            ? ["#78faff", "#ffb44e", "#ff4c56"]
                            : [
                                "#fff8d9",
                                "#c89dff",
                                "#39e5c5",
                                "#ff795d",
                                "#4b9eff",
                                "#ffb434",
                              ])[i],
                        }}
                      />
                      {s}
                    </span>
                  ))}
                  <small>
                    {tab === 0
                      ? "Select a junction"
                      : tab === 1
                        ? "Select a road"
                        : tab === 2
                          ? "Trace a resident"
                          : tab === 4
                            ? "Select a junction"
                            : "Select a vehicle"}
                  </small>
                </div>
                <div className="transport">
                  <button
                    className="primary"
                    aria-label={
                      playing ? "Pause" : t === turns ? "Replay" : "Run"
                    }
                    onClick={() => {
                      if (t === turns) time(0);
                      play(!playing);
                    }}
                  >
                    {playing ? <Pause /> : <Play />}
                    {playing ? "Pause" : t === turns ? "Replay" : "Run"}
                  </button>
                  <button
                    aria-label="Previous"
                    disabled={!t}
                    onClick={() => seek(t - 1)}
                  >
                    <ChevronLeft />
                  </button>
                  <b>
                    {String(t).padStart(2, "0")} <span>/ 30</span>
                  </b>
                  <button
                    aria-label="Next"
                    disabled={t === turns}
                    onClick={() => seek(t + 1)}
                  >
                    <ChevronRight />
                  </button>
                  <div className="track7">
                    <input
                      aria-label="Turn"
                      type="range"
                      min="0"
                      max="30"
                      value={t}
                      onChange={(e) => seek(+e.target.value)}
                      style={{
                        background:
                          "linear-gradient(90deg,#5ae4bf " +
                          (t / 30) * 100 +
                          "%,#34454d 0)",
                      }}
                    />
                    <div>
                      {[0, 5, 10, 15, 20, 25, 30].map((n) => (
                        <span key={n}>{n}</span>
                      ))}
                    </div>
                  </div>
                  <select
                    aria-label="Speed"
                    value={speed}
                    onChange={(e) => rate(+e.target.value)}
                  >
                    {[0.5, 1, 2, 4].map((n) => (
                      <option key={n} value={n}>
                        {n}×
                      </option>
                    ))}
                  </select>
                </div>
              </section>
              <aside>
                {tab === 0 && (
                  <>
                    {focus >= 0 && (
                      <Inspector
                        f={f}
                        node={focus}
                        select={select}
                        planRoad={(k) => {
                          change(1);
                          road(k);
                        }}
                        dispatch={() => {
                          change(3);
                          select(focus);
                        }}
                      />
                    )}
                    {focus >= 0 && (
                      <button
                        className="explain8"
                        onClick={() => {
                          change(4);
                          trace(pickTraveler(f, focus));
                          select(focus);
                        }}
                      >
                        <BrainCircuit />
                        Inspect decisions at J{focus + 1}
                      </button>
                    )}
                    <Monitor
                      services={() => {
                        play(false);
                        open("City lifelines");
                      }}
                      rescue={(n) => {
                        change(3);
                        select(n);
                      }}
                      f={f}
                      c={cfg}
                      events={events.filter((x) => x.t <= t)}
                      jump={(n, k) => {
                        seek(n);
                        select(k);
                      }}
                    />
                  </>
                )}
                {tab === 4 && (
                  <Decisions
                    {...{
                      run,
                      t,
                      focus,
                      policy,
                      cfg,
                      alternative,
                      compare,
                      forecast,
                      seek,
                    }}
                    id={resident}
                    change={(id) =>
                      decisionResident(id < 0 ? pickTraveler(f) : id)
                    }
                    show={(h) => {
                      play(false);
                      show(h);
                    }}
                    priority={(n) => {
                      choose(policies.indexOf("Balanced"));
                      config({ ...cfg, priority: n });
                    }}
                  />
                )}
                {tab === 1 && (
                  <PlanPanel
                    {...{
                      cfg,
                      plan,
                      policy,
                      t,
                      update,
                      edge,
                      pickRoad,
                      run,
                      seek,
                    }}
                    example={
                      !assigned
                        ? () => {
                            seek(4);
                            choose(0);
                            road(0);
                            set({ ...defaults, intake: 12, population: 1800 });
                            assign({
                              ...emptyPlan,
                              closures: [{ edge: 0, from: 4, until: 9 }],
                            });
                          }
                        : null
                    }
                  />
                )}
                {tab === 2 && resident >= 0 && (
                  <button
                    className="explain8"
                    onClick={() => {
                      change(4);
                      decisionResident(resident);
                    }}
                  >
                    <BrainCircuit />
                    Explain this resident’s route
                  </button>
                )}
                {tab === 2 && (
                  <DistrictPanel
                    {...{ areas, run, t, resident, trace, pickArea, seek }}
                  />
                )}
                {tab === 3 && (
                  <Fleet
                    key={cfg.city + "-" + cfg.aircraft}
                    {...{ f, track, plan, update }}
                    node={focus}
                    select={onMap}
                    follow={pickUnit}
                  />
                )}
              </aside>
            </div>
            <section className="telemetry7">
              {Object.entries({
                "Road queue": f.roadQueue,
                "Intake queue": f.intakeQueue,
                "By ambulance": f.assisted,
                "Vehicle waits": f.trafficWait,
                "Signal outages": f.lights.filter((x) => x === 2).length,
                "Collapsed blocks": f.damage.filter((d) => d === 1).length,
                Exposure: f.exposure,
              }).map(([k, v]) => (
                <div key={k}>
                  {k}
                  <b>{num(v)}</b>
                </div>
              ))}
            </section>
            <details className="details7">
              <summary>
                {t < 30 ? "Next turn breakdown" : "Final status"} ·{" "}
                {num(cfg.population - f.sheltered)} outside
              </summary>
              <p>
                {t < 30
                  ? [
                      f.moving + " moving or arriving",
                      f.delayed + " preparing or resting",
                      f.queued + " queued",
                      f.isolated + " isolated",
                      f.noBed + " without a bed",
                    ].join(" · ")
                  : "The 30-turn simulation is complete."}
              </p>
              <p>
                {f.traffic.filter((v) => v.status === "Driving").length}{" "}
                vehicles crossing ·{" "}
                {f.responders.reduce((a, v) => a + v.passengers.length, 0)}{" "}
                onboard ·{" "}
                {f.responders.filter((v) => v.status === "Spraying").length}{" "}
                engines spraying · {f.ignitions.length} secondary ignitions
              </p>
              <p>
                Slower residents sheltered {f.slowSafe} /{" "}
                {run.people.filter((p) => p.slow).length}.{" "}
                {run.people.filter((p) => p.partner > p.id).length} pairs travel
                together. Vehicle waits and exposure are cumulative.
              </p>
            </details>
          </>
        )}
        <div hidden={page !== 1}>
          <Research
            review={(i) => {
              choose(i);
              change(0);
              go(0);
              window.scrollTo(0, 0);
            }}
            key={JSON.stringify([cfg, plan])}
            runs={page === 1 ? allRuns() : null}
            {...{ cfg, plan, t }}
          />
        </div>
        {page === 2 && <ArchiveView study={study} load={load} />}
        <footer>
          Fictional city and hazards · Research simulation only · Never use for
          emergency guidance.<span>Relay 19.0</span>
        </footer>
      </div>
      {modal && (
        <Modal title={modal} close={close}>
          {modal === "System status" ? (
            <Status run={run} cfg={cfg} />
          ) : modal === "City lifelines" ? (
            <Lifelines
              {...{ cfg, plan, policy, run, t, seek }}
              apply={(backup) => {
                config({ ...cfg, backup });
                close();
              }}
              inspect={(node) => {
                change(0);
                select(node);
                close();
              }}
              trace={(id) => {
                change(4);
                trace(id);
                seek(run.people[id].ready);
                close();
              }}
            />
          ) : modal === "Scenario settings" ? (
            <>
              <p>Changes recompute the full replay at the selected turn.</p>
              <div className="presets7">
                <button
                  onClick={() => {
                    if (config(lifelines)) choose(4);
                  }}
                >
                  V11 lifelines
                </button>
                <button
                  onClick={() => {
                    if (config(metropolis)) choose(4);
                  }}
                >
                  V10 city
                </button>
                <button
                  onClick={() => {
                    if (
                      config({
                        ...stressCity,
                        city: cfg.city || 1,
                        infrastructure: 1,
                        awareness: 1,
                      })
                    )
                      choose(4);
                  }}
                >
                  10,000 residents
                </button>
                <button
                  onClick={() => {
                    if (config(response)) choose(policies.indexOf("Balanced"));
                  }}
                >
                  V8 response
                </button>
                <button
                  onClick={() => {
                    if (config(urban)) choose(0);
                  }}
                >
                  Urban V7
                </button>
                <button
                  onClick={() =>
                    config({
                      ...lifelines,
                      city: 2,
                      hazard: "Wildfire",
                      weather: 0,
                      wind: -1,
                    })
                  }
                >
                  Wildfire
                </button>
                <button
                  onClick={() => {
                    if (config(defaults)) choose(0);
                  }}
                >
                  Classic V6
                </button>
              </div>
              <div className="controls">{keys.map(field)}</div>
              <p>
                Linked services connect sector power to drainage, signals and
                intake. Meridian Classic uses independent services. Generator
                fuel lasts eight outage turns. Hazard and neighborhood cues can
                make households ready sooner. Helicopters carry up to six
                residents from junctions cut off from shelter by road. Large
                runs sample map markers and count every resident. Pairing is
                sampled among residents at the same home junction. A pair leaves
                together and walks at the slower pace. Cascade enables signal
                outages and secondary fires during shaking. Team MAPPO
                coordinates ambulance and bus pickups. Balanced priority applies
                only to the Balanced routing policy.
              </p>
              <button className="mint7" onClick={close}>
                Done <ArrowRight />
              </button>
            </>
          ) : (
            <>
              <p>
                Apply a cascade to save it in a V15 plan. Other plans keep the
                V14 crew, V13 network or V11 standard format. Import V6–V9, V11
                or V13–V15 files.
              </p>
              <div className="exportList7">
                <StudyFile {...{ cfg, plan, policy, t, load }} />
                <button
                  onClick={() =>
                    csv(
                      cfg,
                      plan,
                      allRuns().map((r, i) =>
                        outcome(r, policies[i], cfg.seed),
                      ),
                    )
                  }
                >
                  Results CSV
                </button>
                <button className="report" onClick={saveReport}>
                  Study report
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </main>
  );
}
