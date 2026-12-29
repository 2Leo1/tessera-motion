# Iris

Open [Iris.tessera](Iris.tessera) in Studio to play an eight-second loop. The
centre sculpture and all seven moons use the same embedded mesh. Change
**Copies** on *Folded moons* to redistribute the satellites, or switch the
material on *Iris* between satin and chrome to compare reflections.

To start from one object, drop [iris.obj](iris.obj) into a scene. This original
model uses 86 positions and 98 triangles after triangulation. Each blade forms
a separate group with relative indices. No material library is required.

From the repository root, render a frame with the standalone Blood tool.

```sh
build/tessera frame examples/obj/Iris.tessera iris.png --time 2 --samples 2
```

## По-русски

Открой [Iris.tessera](Iris.tessera) в редакторе. У центральной фигуры и семи
спутников одна и та же модель. Измени **Копии** у слоя *Folded moons*, затем
поменяй материал слоя *Iris* с хрома на сатин. Чтобы собрать свою сцену с нуля,
перетащи в неё [iris.obj](iris.obj). Внешние материалы не понадобятся.
