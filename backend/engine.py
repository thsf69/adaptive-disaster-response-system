"""Deterministic Mesa agents communicating through a shared city model."""

from typing import Literal
import mesa
import networkx as nx
from pydantic import BaseModel, Field, model_validator


class Closure(BaseModel):
    a: int = Field(ge=0, lt=96)
    b: int = Field(ge=0, lt=96)
    start: int = Field(ge=0, lt=30)
    end: int = Field(gt=0, le=31)

    @model_validator(mode="after")
    def check(self):
        x, y = divmod(self.a, 8)
        u, v = divmod(self.b, 8)
        if abs(x - u) + abs(y - v) != 1 or self.start >= self.end:
            raise ValueError("Expected adjacent junctions and a nonempty time interval")
        return self


class Scenario(BaseModel):
    hazard: Literal["flood", "wildfire"] = "flood"
    tick: int = Field(0, ge=0, le=30)
    seed: int = Field(42, ge=0, le=999999)
    severity: int = Field(2, ge=1, le=3)
    capacity: int = Field(480, ge=100, le=900)
    closures: list[Closure] = Field(default_factory=list, max_length=24)
    teams: int = Field(3, ge=0, le=8)
    policy: Literal["adaptive", "distance"] = "adaptive"


class Role(mesa.Agent):
    def report(self, message):
        self.model.log.append(dict(name=type(self).__name__, message=message))


class Disaster(Role):
    def step(self):
        m = self.model
        self.level = min(1.65, 0.55 + m.t * 0.047 * m.cfg.severity)
        self.report(f"{m.cfg.hazard.title()} intensity {self.level:.2f}")


class Risk(Role):
    def step(self):
        m = self.model
        for x, y in m.base:
            distance = (
                abs(y - 3) * 0.46 + abs(x - 6) * 0.06
                if m.cfg.hazard == "flood"
                else ((x - 6) ** 2 + (y - 4) ** 2) ** 0.5 * 0.31
            )
            m.risk[x, y] = round(max(0, min(1, m.disaster.level - distance)), 3)
        self.report(f"{sum(v >= 0.8 for v in m.risk.values())} severe cells")


class Traffic(Role):
    def step(self):
        m = self.model
        m.graph = m.base.copy()
        m.closed = []
        manual = {
            frozenset((divmod(c.a, 8), divmod(c.b, 8)))
            for c in m.cfg.closures
            if c.start <= m.t < c.end
        }
        for a, b in m.base.edges:
            peak = max(m.risk[a], m.risk[b])
            if peak >= 0.8 or frozenset((a, b)) in manual:
                m.graph.remove_edge(a, b)
                m.closed.append([a, b])
                continue
            load = m.flow.get(frozenset((a, b)), 0)
            m.graph[a][b].update(
                cost=1 + 5 * peak + load / 20, limit=24 if peak < 0.5 else 12
            )
        self.report(f"{len(m.closed)} roads closed")


class Shelter(Role):
    def step(self):
        m = self.model
        self.free = {
            n: m.cfg.capacity - used for n, used in m.used.items() if m.risk[n] < 0.8
        }
        self.report(f"{sum(self.free.values())} open places before planning")


class Planner(Role):
    def step(self):
        m = self.model
        weight = "cost" if m.cfg.policy == "adaptive" else None
        routes = {
            s: nx.single_source_dijkstra(m.graph, s, weight=weight)
            for s in m.shelter.free
        }
        m.plans = []
        m.waiting = 0
        m.isolated = 0
        for n in m.order:
            left = m.people[n]
            for s in sorted(routes, key=lambda s: routes[s][0].get(n, float("inf"))):
                if n not in routes[s][1]:
                    continue
                size = min(left, m.shelter.free[s])
                if size:
                    m.plans.append(
                        dict(
                            origin=n, shelter=s, count=size, path=routes[s][1][n][::-1]
                        )
                    )
                    m.shelter.free[s] -= size
                    left -= size
                if not left:
                    break
            m.waiting += left
            if not any(n in route[1] for route in routes.values()):
                m.isolated += left
        self.report(
            f"{len(m.plans)} groups routed · {m.waiting} without a route or space"
        )


class Resources(Role):
    def step(self):
        m = self.model
        demand = {}
        for p in m.plans:
            if len(p["path"]) < 2:
                continue
            a, b = p["path"][:2]
            k = frozenset((a, b))
            demand[k] = demand.get(k, 0) + p["count"]
        m.crews = []
        for edge in sorted(demand, key=demand.get, reverse=True):
            if len(m.crews) >= m.cfg.teams:
                break
            a, b = sorted(edge)
            road = m.graph[a][b]
            if demand[edge] > road["limit"]:
                road["limit"] += 12
                m.crews.append([a, b])

        m.queued = sum(
            max(0, load - m.graph.edges[tuple(edge)]["limit"])
            for edge, load in demand.items()
        )
        self.report(f"{len(m.crews)} of {m.cfg.teams} crews assigned to bottlenecks")


class Coordinator(Role):
    def step(self):
        m = self.model
        m.order = sorted((n for n in m.people if m.people[n]), key=lambda n: -m.risk[n])
        m.shelter.step()
        m.planner.step()
        m.resources.step()
        self.report(f"{len(m.order)} occupied cells prioritized by risk")

    def move(self):
        m = self.model
        m.flow = {}
        for p in m.plans:
            a = p["origin"]
            count = p["count"]
            b = a
            if len(p["path"]) > 1:
                b = p["path"][1]
                k = frozenset((a, b))
                count = min(count, m.graph[a][b]["limit"] - m.flow.get(k, 0))
                m.flow[k] = m.flow.get(k, 0) + count
            m.people[a] -= count
            if b == p["shelter"]:
                m.used[b] += count
            else:
                m.people[b] += count


class City(mesa.Model):
    def __init__(self, cfg):
        super().__init__(rng=cfg.seed)
        self.cfg = cfg
        self.base = nx.grid_2d_graph(12, 8)
        self.used = dict.fromkeys([(0, 0), (11, 0), (0, 7), (11, 7)], 0)
        self.people = {
            n: 0 if n in self.used else self.random.randint(5, 35) for n in self.base
        }
        self.total = sum(self.people.values())
        self.flow = {}
        self.exposure = 0
        self.risk = {}
        self.t = 0
        self.disaster = Disaster(self)
        self.rater = Risk(self)
        self.traffic = Traffic(self)
        self.shelter = Shelter(self)
        self.planner = Planner(self)
        self.resources = Resources(self)
        self.coordinator = Coordinator(self)
        self.plan()

    def plan(self):
        self.log = []
        for agent in (self.disaster, self.rater, self.traffic, self.coordinator):
            agent.step()

    def step(self):
        self.exposure += sum(self.people[n] for n in self.people if self.risk[n] >= 0.5)
        self.coordinator.move()
        self.t += 1
        self.plan()

    def snapshot(self):
        safe = sum(self.used.values())
        return dict(
            tick=self.t,
            total=self.total,
            evacuated=safe,
            assigned=self.total - safe - self.waiting,
            unassigned=self.waiting,
            isolated=self.isolated,
            no_space=self.waiting - self.isolated,
            queued=self.queued,
            exposure=self.exposure,
            agents=self.log,
            allocations=self.plans,
            closed=self.closed,
            crews=self.crews,
            nodes=[
                dict(x=x, y=y, risk=self.risk[x, y], population=p)
                for (x, y), p in self.people.items()
            ],
            shelters=[
                dict(x=x, y=y, capacity=self.cfg.capacity, used=v)
                for (x, y), v in self.used.items()
            ],
        )


def simulate(s):
    city = City(s)
    for _ in range(s.tick):
        city.step()
    return city.snapshot()
