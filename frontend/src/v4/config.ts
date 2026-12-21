import { cities } from "./cities.ts";
import type { Settings } from "./model";
export const dispatchNames = ["Greedy", "Q-learning", "Crew MAPPO"] as const;
export const labels: Record<keyof Settings, string> = {
  city: "City",
  infrastructure: "Infrastructure",
  backup: "Backup generator",
  awareness: "Departure behavior",
  aircraft: "Rescue helicopters",
  hazard: "Scenario",
  severity: "Severity",
  population: "Residents",
  beds: "Beds per site",
  slow: "Slower walkers",
  teams: "Road crews",
  outage: "Halt from T5",
  seed: "Population seed",
  intake: "Intake per turn",
  bridge: "Bridge closure",
  wind: "Fire spread",
  weather: "Weather",
  ambulances: "Ambulances",
  engines: "Fire engines",
  damage: "Block damage",
  dispatch: "Crew dispatch",
  buses: "Evacuation buses",
  traffic: "Civilian vehicles",
  families: "Household pairing",
  cascade: "Quake cascades",
  busPolicy: "Rescue dispatch",
  priority: "Balanced priority",
  crowd: "Crowd response",
};
export const label = (k: string, v: string | number) => {
  switch (k) {
    case "infrastructure":
      return +v ? "Linked services" : "Independent";
    case "backup":
      return +v < 0 ? "None" : "Sector " + "ABCD"[+v];
    case "awareness":
      return +v ? "Hazard and neighbors" : "Scheduled";
    case "city":
      return cities[+v].name;
    case "bridge":
      return (
        { "-1": "None", "2": "West", "5": "Central", "9": "East" } as Record<
          string,
          string
        >
      )[v];
    case "outage":
      return ["None", "Site A", "Site B", "Site C", "Site D"][+v + 1];
    case "wind":
      return ["West", "Calm", "East"][+v + 1];
    case "severity":
      return ["Low", "Medium", "High"][+v - 1];
    case "traffic":
      return +v === 0 ? "None" : v;
    case "weather":
      return ["Clear", "Showers", "Storm"][+v];
    case "dispatch":
      return dispatchNames[+v];
    case "busPolicy":
      return ["Demand", "Bus MAPPO", "Team MAPPO"][+v];
    case "priority":
      return ["Balanced", "Lower exposure", "Fewer queues"][+v];
    case "crowd":
      return ["Off", "Moderate", "High"][+v];
    case "damage":
    case "cascade":
      return +v ? "On" : "Off";
    case "families":
    case "slow":
      return v + "%";
    default:
      return v;
  }
};
