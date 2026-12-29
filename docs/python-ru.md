# Tessera из Python

[English](python.md) · [Библиотека для C и C++](abi.md)

В сборке для своей системы открой папку `native`. Запусти `python3 tide.py` на macOS или Linux, `python tide.py` в Windows. Нужен 64-разрядный Python 3.10 или новее. Для рендера оставь рядом с `tessera.py` библиотеку `libtessera.dylib`, `libtessera.so` или `tessera.dll` из того же архива. Зависимостей из pip нет.

Получатся кадр `Tide.png` и редактируемая сцена `Tide.tessera`. Повторный запуск заменит эти файлы в текущей папке. Открой проект в Studio и выбери парус. В `tide.py` у обоих парусов, мачты, вымпела и корпуса общий родитель `row1-0`. Попробуй заменить `pin=58` на `pin=110`. Лодка переедет на другую часть волны и продолжит качаться вместе с ней.

## Первая петля

Сохрани рядом со скриптом `tide.py` файл `orbit.py` и запусти его.

```python
from tessera import Scene

scene = Scene(960, 540, duration=4, fps=30, background="#121529")
arc = scene.add("rect", layout="ring", count=144, radius=175,
                size=3, sy=18, fan=1, color="#75f8e6", end_color="#ff725d")
arc.sweep("twist", 0, 4, 0, 3)
arc.bind("radius", "sine", 22, rate=2)
scene.save("orbit.tessera")
with scene.render(samples=2) as film:
    film.save("still.png", seconds=1.5)
```

`Scene` и `Layer` работают как обычные словари Python. `scene.add` кладёт новый слой поверх предыдущих. `sweep` ведёт значение к цели к середине интервала и обратно. `bind` добавляет колебание к текущему значению. За четыре секунды радиус кольца расширится и сузится дважды.

`scene.save` записывает JSON и работает даже без библиотеки. `scene.render` создаёт независимый снимок сцены и проверяет его в Blood. Открой новый `Film`, чтобы увидеть изменения после правки словаря.

## Кадры в памяти

Выполни пример после `orbit.py`. Можно подставить файл монтажа версии 2 со сценами, которые поддерживает нативный рендерер.

```python
from tessera import Film

with Film("orbit.tessera", scale=0.5) as film:
    print(film.width, film.height, film.mode, film.duration, len(film))
    assert film.frame(36, fps=24) == film.at(1.5)
    buf = bytearray(film.nbytes)
    with open("orbit.rgb", "wb") as stream:
        for image in film.frames(fps=24, into=buf):
            stream.write(image)
```

В `orbit.rgb` будет 96 кадров 480 × 270. Один пиксель занимает три байта RGB или четыре RGBA с прямой альфой, когда сцена прозрачная. Строки идут сверху вниз без отступов. Без `into` каждый вызов даёт самостоятельный объект `bytes`. С `into` результат ссылается на тот же буфер и обновится при следующей записи. Сделай `bytes(image)`, если нужно сохранить кадр отдельно.

- `Film` принимает путь, словарь или байты JSON в UTF-8. `at` работает от нуля до конца фильма, исключая последнюю границу. Индексы кадров начинаются с нуля. `frames(start, stop)` исключает `stop`.
- `fps` при выборке от 1 до 240. `scale` от 0,1 до 4. `samples` от 1 до 4 по каждой оси. Значение 2 рисует четыре образца на пиксель. `detail=4` включает автоматическую детализацию.
- Для параллельного вывода открой отдельный `Film` в каждом потоке. Обращения к одному фильму идут по очереди. Закрывай фильм через `with` или `close()`.
- При `StudioRequired` используй Studio для браузерных шрифтов, пользовательских шейдеров или других эффектов, требующих браузер.
- В исходном репозитории сначала выполни `python3 tools/build.py --native`. Пример лежит в `bindings/python`. Другую доверенную библиотеку можно выбрать полным путём через `TESSERA_LIBRARY`.
