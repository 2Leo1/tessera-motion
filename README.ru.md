# Tessera

Графический движок на [Blood](https://github.com/anomalyco/blood) и автономный редактор 2D- и 3D-анимации.

[Скачать студию](https://github.com/2Leo1/tessera-motion/releases/download/v0.1.0-beta.1/Tessera.html) · [Скачать демофильм, 55 секунд](https://github.com/2Leo1/tessera-motion/releases/download/v0.1.0-beta.1/Tessera-Signal-garden-1080p60.mp4) · [Руководство](docs/studio-ru.md) · [English](README.md)

[![Фрагменты фильма Signal garden, сделанного в Tessera](docs/media/reel.webp)](examples/film/signal-garden.tessera)

В *Signal garden* можно разобрать любой кадр. Выбери **Сцены → Открыть демофильм**, нажми **Пробел** для паузы и протяни ползунок через склейку. В [проекте](examples/film/signal-garden.tessera) сохранены слои, монтаж и записанные движения.

## Как запустить

Скачай [Tessera.html](https://github.com/2Leo1/tessera-motion/releases/download/v0.1.0-beta.1/Tessera.html) и открой в современном браузере на компьютере. Внутри уже есть движок, редактор и 17 примеров. Всё работает без интернета, регистрации и локального сервера. Выбрать язык можно в меню **Tessera → Русский**.

В сборке под твою систему есть отдельное окно студии, рендерер для терминала и библиотека для C и Python. Распакуй архив целиком.

| Сборка | Что открыть | Требования |
| --- | --- | --- |
| [Windows x64](https://github.com/2Leo1/tessera-motion/releases/download/v0.1.0-beta.1/Tessera-0.1.0-windows-x86_64.zip) | `TesseraStudio.exe` | [WebView2](desktop/windows/README.md) |
| [macOS с Apple silicon](https://github.com/2Leo1/tessera-motion/releases/download/v0.1.0-beta.1/Tessera-0.1.0-macos-arm64.tar.gz) | `Tessera Studio.app` | [macOS 15+](desktop/macos/README.md) |
| [Linux x64](https://github.com/2Leo1/tessera-motion/releases/download/v0.1.0-beta.1/Tessera-0.1.0-linux-x86_64.tar.gz) · [ARM64](https://github.com/2Leo1/tessera-motion/releases/download/v0.1.0-beta.1/Tessera-0.1.0-linux-arm64.tar.gz) | `./tessera-studio` | [GTK 3 и WebKitGTK 4.1](desktop/linux/README.md) |
| [Автономная студия с проектами и инструкциями](https://github.com/2Leo1/tessera-motion/releases/download/v0.1.0-beta.1/Tessera-0.1.0-Portable.zip) | `Tessera.html` | Для всех эффектов нужен WebGL 2 |

Это бета-версия. Приложение для Mac подписано локально и не прошло нотариальную проверку Apple. У сборки для Windows нет сертификата издателя. Если Linux ограничивает запуск песочницы WebKit, студия предложит открыть редактор в браузере. В каждый архив входит `Tessera.html`. [Требования к системе для рендера на процессоре](docs/platforms.md)

## Что попробовать

![Сцена Nocturne в русской версии студии с инструментами рисования и ключевыми кадрами](docs/media/studio-ru.jpg)

- **Нарисуй моргание.** В сцене *Nocturne* дважды нажми на штрих. Создай дубль рисунка, потяни за линию века и посмотри, как студия достраивает промежуточные кадры. [Анимация рисунка](docs/sketch-ru.md)
- **Задай ритм жестом.** В пустой сцене нажми **W** и проведи по полю из 900 шестиугольников. Волна пройдёт по ним в том же порядке с учётом скорости твоей руки. [Кисть времени](docs/time-brush-ru.md)
- **Собери объёмную форму.** Нажми **D**, нарисуй профиль вазы или траекторию трубки. Модель можно выгрузить в OBJ. [Рисунок в 3D](docs/drawing-ru.md)
- **Свяжи движения слоёв.** Проведи кистью через частицы, чтобы растолкать их или проявить под ними другой слой. [Следы касания](docs/contact.md)
- **Смонтируй под звук.** Загрузи локальный трек и расставь метки или привяжи движение к частотам. Сохрани исходный аудиофайл отдельно, чтобы подключить его при следующем открытии. [Звук](docs/sound.md) · [Монтаж](docs/montage-ru.md)

Файл `.tessera` сохраняет проект для дальнейшего редактирования. В студии можно получить PNG, серию кадров, GIF, MP4, WebM или автономный HTML-плеер. Доступные видеокодеки и поддержка аудио зависят от браузера. Через [FFmpeg](docs/film.md) также можно вывести ProRes и FFV1 без потерь.

## Движок в коде

[Ядро на Blood](engine/) вычисляет движение и геометрию в заданный момент времени. Оно компилируется в машинный код и WebAssembly. Интерфейс студии написан на JavaScript и использует WebGL 2 для отрисовки на видеокарте. Рендерер на процессоре работает без окна. Для системных шрифтов, собственных [шейдеров GLSL](docs/shaders.md) и части эффектов нужна студия.

[Примеры на Blood](examples/blood/) · [Браузерный API](docs/engine.md) · [Набор разработчика](https://github.com/2Leo1/tessera-motion/releases/download/v0.1.0-beta.1/Tessera-Developer-Kit.zip) · [C и C++](docs/abi.md) · [Python](docs/python-ru.md)

Чтобы получить кадр на отметке в две секунды, открой терминал в распакованной папке `Tessera`. В Windows используй `.\tessera.exe`.

```sh
./tessera frame examples/02-china-blue.tessera still.png --time 2
```

Сохрани этот скрипт в папке `native` и запусти его с помощью 64-битного Python 3.10 или новее. Получится картинка `still.png` и проект `pulse.tessera`, который можно открыть в студии.

```python
from tessera import Scene

scene = Scene(960, 540, duration=4, fps=30)
ring = scene.add("rect", layout="ring", radius=175, count=144, size=3, sy=18, fan=1)
ring.sweep("twist", 0, 4, 0, 3)
scene.save("pulse.tessera")
with scene.render() as film:
    film.save("still.png", seconds=1.5)
```

## Сборка и тесты

В [инструкции по сборке](docs/build.md) описана установка Blood 0.0.26, Python, Clang и инструментов WebAssembly. Для замеров на своём компьютере есть [руководство по производительности](docs/performance.md).

```sh
python3 tools/build.py --native
python3 tools/verify.py --all --long --keep-going
```

Если обнаружишь ошибку, [создай задачу](https://github.com/2Leo1/tessera-motion/issues/new). Укажи систему, версию программы, способ рендера и шаги для повторения. Если можешь, приложи небольшой проект без личных данных.

## Лицензия

Tessera распространяется по [лицензии MIT](LICENSE). © 2026 2Leo1.
