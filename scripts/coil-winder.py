"""Models the coil winder sample with CadQuery and writes it as a STEP assembly.

    pip install cadquery
    python scripts/coil-winder.py
"""

from pathlib import Path

import cadquery as cq
from cadquery import Color, Location, Vector

OUT = Path(__file__).parent.parent / "samples" / "Coil winder" / "Coil winder.step"


def paint(code):
    return Color(*[int(code[i : i + 2], 16) / 255 for i in (1, 3, 5)])


BONE = paint("#dcd8cb")
SLATE = paint("#4b5b65")
MIST = paint("#a9c1cc")
CLAY = paint("#cf6a38")
STEEL = paint("#c3c8cc")
BRASS = paint("#c8a251")
COPPER = paint("#c27a4d")
INK = paint("#2d3235")

# everything that turns is drawn along X, so most sketches start on the YZ plane
SIDE = cq.Workplane("YZ")
TOP = cq.Workplane("XY")
SCREWS = [(-46, -13), (-46, 13), (46, -13), (46, 13)]
FEET = [(-60, -30), (60, -30), (60, 30), (-60, 30)]
AXIS = 12 + 40  # height of the shaft


def ring(outer, inner, width):
    return SIDE.circle(outer / 2).circle(inner / 2).extrude(width)


def base():
    b = TOP.box(156, 92, 12, centered=(True, True, False))
    b = b.edges("|Z").fillet(14).faces(">Z").edges().fillet(2.2)
    b = b.faces(">Z").workplane(origin=(0, 0, 12)).pushPoints(SCREWS).hole(5.4)
    b = b.faces("<Z").workplane(origin=(0, 0, 0)).pushPoints(SCREWS).hole(9.5, 6)
    name = cq.Workplane("XZ", origin=(0, -46, 6)).text("COIL WINDER", 7.5, 1.0, combine=False, kind="bold")
    return b.cut(name.translate((0, 0.9, 0)))


def post(side):
    p = SIDE.moveTo(-21, 0).lineTo(-21, 40).threePointArc((0, 61), (21, 40)).lineTo(21, 0).close()
    p = p.extrude(14).translate((-7, 0, 0))
    p = p.cut(SIDE.center(0, 40).circle(5.5).extrude(20).translate((-10, 0, 0)))
    p = p.cut(SIDE.center(0, 40).circle(11).extrude(7).translate((0 if side > 0 else -7, 0, 0)))
    p = p.faces("<Z").workplane(centerOption="CenterOfBoundBox").pushPoints([(0, -13), (0, 13)]).hole(4.2, 16)
    return p.edges("%CIRCLE").edges(">X or <X").chamfer(0.5)


def bearing():
    shell = ring(22, 17.6, 7).union(ring(12.4, 8, 7))
    return shell.union(ring(17.6, 12.4, 5.4).translate((0.8, 0, 0)))


def flange():
    f = SIDE.circle(29).circle(4.1).extrude(3).edges("%CIRCLE").edges(">X or <X").chamfer(0.6)
    for k in range(3):
        f = f.cut(SIDE.transformed(rotate=(0, 0, 120 * k)).center(0, 20.5).slot2D(9, 3.4, 90).extrude(3))
    return f


def winding():
    outside = cq.selectors.RadiusNthSelector(-1)
    return ring(45, 26, 40).faces(">X or <X").edges("%CIRCLE").edges(outside).fillet(1.4)


def collar():
    c = ring(18, 8, 9).faces(">X or <X").edges().chamfer(0.7)
    return c.cut(cq.Workplane("XY", origin=(4.5, 0, 0)).circle(1.7).extrude(12))


def crank():
    arm = SIDE.center(0, -26).slot2D(74, 18, 90).extrude(6).cut(SIDE.circle(4).extrude(6))
    arm = arm.cut(SIDE.center(0, -52).circle(2.6).extrude(6))
    return arm.edges("%CIRCLE or |X").edges(">X or <X").chamfer(0.6)


def knob():
    k = SIDE.circle(10).extrude(38).faces(">X").edges().fillet(5).faces("<X").edges().fillet(2.5)
    return k.cut(SIDE.circle(2.7).extrude(38)).cut(SIDE.circle(4.8).extrude(5).translate((33.2, 0, 0)))


def bolt():
    b = SIDE.circle(2.5).extrude(50).union(SIDE.circle(4.4).extrude(4.4).translate((45, 0, 0)))
    return b.cut(SIDE.polygon(6, 4.6).extrude(2.4).translate((47.2, 0, 0)))


def screw():
    s = TOP.circle(2.5).extrude(20).union(TOP.circle(4.4).extrude(-5))
    return s.cut(TOP.polygon(6, 4.6).extrude(3).translate((0, 0, -5.2)))


def nut():
    rounded = SIDE.circle(7.1).extrude(6.5).faces(">X or <X").edges().chamfer(0.6)
    return SIDE.polygon(6, 15).circle(4).extrude(6.5).intersect(rounded)


winder = cq.Assembly(name="Coil winder")


def add(shape, name, color, x=0, y=0, z=0):
    winder.add(shape, name=name, color=color, loc=Location(Vector(x, y, z)))


add(base(), "base", BONE)
foot = TOP.circle(8).extrude(-5).faces("<Z").edges().fillet(1.6)
for i, (x, y) in enumerate(FEET, 1):
    add(foot, f"rubber foot {i}", INK, x, y, 0)
add(post(-1), "left post", SLATE, -46, 0, 12)
add(post(1), "right post", SLATE, 46, 0, 12)
race = bearing()
add(race, "bearing 1", STEEL, -53, 0, AXIS)
add(race, "bearing 2", STEEL, 46, 0, AXIS)
fastener = screw()
for i, (x, y) in enumerate(SCREWS, 1):
    add(fastener, f"post screw {i}", STEEL, x, y, 6)
add(SIDE.circle(4).extrude(172).faces("<X or >X").chamfer(0.8), "shaft", STEEL, -62, 0, AXIS)
add(ring(26, 8.1, 46), "spool core", MIST, -23, 0, AXIS)
disc = flange()
add(disc, "spool flange 1", MIST, -26, 0, AXIS)
add(disc, "spool flange 2", MIST, 23, 0, AXIS)
add(winding(), "copper winding", COPPER, -20, 0, AXIS)
stop = collar()
add(stop, "collar 1", BRASS, -36, 0, AXIS)
add(stop, "collar 2", BRASS, 27, 0, AXIS)
add(crank(), "crank arm", CLAY, 92, 0, AXIS)
add(nut(), "shaft nut", STEEL, 98.4, 0, AXIS)
add(knob(), "crank handle", CLAY, 99, 0, AXIS - 52)
add(bolt(), "handle bolt", STEEL, 87, 0, AXIS - 52)

OUT.parent.mkdir(parents=True, exist_ok=True)
winder.export(str(OUT)) if hasattr(winder, "export") else winder.save(str(OUT))
print(OUT)
