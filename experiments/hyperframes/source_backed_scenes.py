#!/usr/bin/env python3
"""Source-backed diagram compiler. Objects are registry assets, never drawings.

Private review only. Diagrams/labels/routes and illustrative data are authored
structure; every visible technology symbol resolves to a staged source asset.
"""
from _production import load

_scenes = load("technical_scenes")
from framepilot_video.technical_scenes import (
    POSITIONS, item, scene, validate_scene, esc, icon, edge_points, graph, table, comparison,
)

CONCEPTS = {"generic:client", "kubernetes:pod", "kubernetes:service"}




CLIENT = item("client", "generic:client", "left", "Client", "Read-only stock check")
SERVICE = item("service", "kubernetes:service", "center", "Service", "10.96.0.10")
OLD = item("old", "kubernetes:pod", "upper", "Pod A", "10.0.0.12")
NEW = item("new", "kubernetes:pod", "lower", "Pod B", "10.0.0.27")
SINGLE = item("old", "kubernetes:pod", "right", "Pod A", "10.0.0.12")
REPLACEMENT = item("new", "kubernetes:pod", "right", "Pod B", "10.0.0.27")
OLD_CENTER = item("old", "kubernetes:pod", "center", "Pod A", "10.0.0.12")




# Exact pilot shot roster. The compiler below is independent of shot numbers.
# All addresses and results are explicitly illustrative, not live observations.
SCENES = (
    scene("A request disappears", [CLIENT,SINGLE], [("client","old")], [("client","old")],
          "Stock check request", "Connection failed", initial_route=("client","old"), inactive=("old",)),
    scene("A Pod can be replaced", [OLD_CENTER,REPLACEMENT], [], [],
          "Original Pod address", "Replacement has a different address", inactive=("old",),show=("new",)),
    scene("Why Kubernetes Services exist", [CLIENT,SERVICE,OLD,NEW],
          [("client","service"),("service","old")],[("client","service"),("service","new")],
          "Changing backends", "A stable destination", final_route=("client","service","new"), inactive=("old",)),
    scene("Direct Pod addressing", [CLIENT,SINGLE], [("client","old")],[("client","old")],
          "Client uses Pod IP", "Old address may stop working",initial_route=("client","old"),inactive=("old",)),
    scene("Stale addresses", [CLIENT,OLD,NEW], [("client","old")],[("client","old")],
          "Client caches one backend address", "New Pod has a different IP",inactive=("old",),show=("new",)),
    scene("Stable identity", [CLIENT,SERVICE,OLD,NEW], [("client","service"),("service","old")],
          [("client","service"),("service","new")],"Backend identity can change","Service address stays stable",
          inactive=("old",),final_route=("client","service","new")),
    scene("ClusterIP Service", [CLIENT,SERVICE,OLD,NEW], [("client","service"),("service","old")],
          [("client","service"),("service","new")],"One virtual address","Same Service IP, different backend",
          inactive=("old",),final_route=("client","service","new")),
    scene("EndpointSlice conditions", [OLD,NEW], [], [],
          "Illustrative endpoint records","One endpoint is no longer ready",mode="table",inactive=("old",),
          data=[["10.0.0.12","true","false"],["10.0.0.27","true","true"]]),
    scene("A network abstraction", [CLIENT,SERVICE,NEW], [("client","service"),("service","new")],
          [("client","service"),("service","new")],"Logical route, not a Service process","Traffic to eligible endpoint",
          final_route=("client","service","new")),
    scene("Routing updates take time", [CLIENT,SERVICE,OLD,NEW], [("client","service"),("service","old")],
          [("client","service"),("service","new")],"Endpoint membership changes","Routing can converge",
          inactive=("old",)),
    scene("Two separate requests", [CLIENT,SERVICE,OLD,NEW],[("client","service"),("service","old")],
          [("client","service"),("service","new")],"Request A fails","New request B reaches eligible Pod",
          initial_route=("client","service","old"),final_route=("client","service","new"),inactive=("old",)),
    scene("Application resilience", [CLIENT,SERVICE,OLD,NEW],[("client","service"),("service","old")],
          [("client","service"),("service","new")],"Read-only request fails","A separate safe retry may succeed",
          initial_route=("client","service","old"),final_route=("client","service","new"),inactive=("old",)),
    scene("Back to the stock check", [CLIENT,SERVICE,NEW],[("client","service"),("service","new")],
          [("client","service"),("service","new")],"Subsequent stock check","Example result: in stock",
          final_route=("client","service","new")),
    scene("A map, not a guarantee", [item("service","kubernetes:service","center","Stable address","Service"),item("new","kubernetes:pod","lower","Availability","Depends on healthy backends")], [], [],
          "Stable Service address","Availability still depends on backends",mode="comparison"),
    scene("A more stable destination", [CLIENT,SERVICE,OLD,NEW],[("client","service"),("service","old")],
          [("client","service"),("service","new")],"One Service, changing backends","Clients keep the stable destination",
          inactive=("old",),final_route=("client","service","new")),
)


def composition(spec, scenes, shots, cues, available):
    return _scenes.composition(spec, scenes, shots, cues, available,
                               heading="SYSTEMS OF TOMORROW · KUBERNETES")
