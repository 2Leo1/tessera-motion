const dictionary={
  begin:'New scene|Новая сцена',
  filmDemo:'Play the sample film|Открыть демофильм',
  story:'Montage|Монтаж',applySource:'Update film|В монтаж',cancelSource:'Discard scene edits|Отменить правки сцены',
  restoreFilm:'Recover montage|Вернуть монтаж',
  typeIdeas:'Animate text…|Оживить текст…',lettering:'Entrance|Эффект',text_unit:'Group by|Деление',
  scenes:'Scenes|Сцены',save:'Save|Сохранить',export:'Export|Экспорт',layer:'Layer|Слой',props:'Properties|Свойства',
  open:'Open project…|Открыть проект…',fresh:'New project|Новый проект',menu:'Project menu|Меню проекта',
  find:'Find commands and properties|Поиск команд и свойств',ideas:'Motion ideas|Идеи движения',
  inspector:'Properties|Свойства',
  previewLimit:'Too much detail for preview|Сцена слишком тяжёлая для предпросмотра',
  previewTip:'Select a layer in the timeline and reduce copies or echoes.|Выбери слой на шкале времени и уменьши число копий или шлейфов.',
  previewReduced:'Preview simplified · Export keeps full quality|Предпросмотр упрощён · Экспорт в полном качестве',
  perform:'Record interaction…|Запись взаимодействия…',
  take:'Record movement|Записать движение',takeHint:'Drag to perform · Shift adds a comet · Esc cancels|Веди мышью · Shift добавит комету · Esc для отмены',
  recording:'Recording|Запись',recorded:'Movement recorded|Движение записано',
  timeBrush:'Time brush|Кисть времени',paintTime:'Draw timing…|Нарисовать ритм…',eraseTime:'Remove timing|Снять эффект',
  trace_loop:'Wrap|Замкнуть',trace_mode:'Reaction|Реакция',
  organize:'Browse layers|Найти слои',folder:'Folder|Папка',solo:'Solo|Соло',
  handles:'Transform and snap|Трансформация и привязка',
  gripScale:'Drag to scale · Shift for 10% steps|Тяни для масштаба · Shift с шагом 10%',
  gripMove:'Move · Shift locks an axis · Ctrl or ⌘ bypasses snap|Двигай · Shift вдоль оси · Ctrl или ⌘ без привязки',
  gripRotate:'Rotate · Shift for 15° steps|Вращай · Shift с шагом 15°',
  gripTumble:'Turn in 3D · Shift for 15° steps|Наклоняй в 3D · Shift с шагом 15°',
  alignGroup:'Align to canvas|Выровнять по холсту',
  alignL:'Align left|По левому краю',alignC:'Center horizontally|По центру горизонтально',
  alignR:'Align right|По правому краю',alignT:'Align top|По верхнему краю',
  alignM:'Center vertically|По центру вертикально',alignB:'Align bottom|По нижнему краю',
  alignBoth:'Center on canvas|В центр холста',
  select:'Select and move|Выбрать и переместить',hand:'Pan view|Двигать вид',pen:'Draw motion|Нарисовать движение',text:'Text|Текст',
  undo:'Undo|Отменить',redo:'Redo|Повторить',size:'Size|Размер',canvasSize:'Canvas size|Размер холста',zoomOut:'Zoom out|Отдалить',zoomIn:'Zoom in|Приблизить',zoomReset:'Fit canvas|Вписать холст',
  focus:'Focus on canvas|Только холст',fit:'Fit|Вписать',name:'Project settings|Параметры проекта',rename:'Rename layer|Переименовать слой',
  play:'Play|Смотреть',pause:'Pause|Пауза',loop:'Loop|Зациклить',previous:'Previous frame|Кадр назад',next:'Next frame|Кадр вперёд',start:'First frame|К началу',time:'Jump to frame|Перейти к кадру',
  geometry:'Geometry|Геометрия',layout:'Layout|Раскладка',shape:'Shape|Форма',count:'Count|Число',color:'Color|Цвет',to:'Morph to|Переход',mix:'Blend|Смешать',
  motion:'Motion|Движение',move:'Style|Тип',speed:'Speed|Скорость',amp:'Amount|Размах',phase:'Phase|Фаза',trail:'Trail|След',
  transform:'Transform|Положение',rotate:'Rotation|Угол',scale:'Scale|Масштаб',opacity:'Opacity|Видимость',x:'X',y:'Y',
  circle:'Dots|Точки',line:'Lines|Линии',tile:'Tiles|Плитки',torus:'Rings|Кольца',box:'Cubes|Кубы',
  coil:'Knot|Узел',helix:'Helix|Спираль',orbit:'Orbit|Орбита',flower:'Petals|Лепестки',sphere:'Sphere|Сфера',grid:'Grid|Сетка',wave:'Wave|Волна',lissa:'Lissajous|Лиссажу',spiral:'Swirl|Вихрь',
  none:'None|Нет',spin:'Spin|Вращение',pulse:'Pulse|Пульс',arrange:'Pattern|Рисунок',layers:'Layers|Слои',visibility:'Toggle visibility|Показать или скрыть',collapse:'Close properties|Свернуть свойства',
  more:'Layer actions|Действия со слоем',copy:'Duplicate|Создать копию',remove:'Delete|Удалить',forward:'Move up|На слой выше',back:'Move down|На слой ниже',
  pick:'New color|Другой цвет',addKey:'Add keyframe|Добавить ключ',delKey:'Remove keyframe|Убрать ключ',cue:'Add beat marker|Добавить метку ритма',frame:'Frame|Кадр',
  pathHint:'Drag across the canvas to record a path|Проведи по холсту, чтобы нарисовать путь',
  pathDelete:'Clear drawn path|Стереть траекторию',language:'Русский|English',ok:'Done|Готово',close:'Close|Закрыть',
  songs:'Choose a scene|Выбери сцену',blank:'Add a shape or text to begin.|Добавь фигуру или текст.',
  bad:'Could not open this project. Your current scene is intact.|Не удалось прочитать файл. Текущая сцена сохранена.',
  png:'Image|Изображение',html:'Interactive loop|Интерактивный цикл',down:'Download started|Загрузка началась',
  restart:'Start over|Начать заново',changed:'Unsaved changes|Есть изменения',help:'Quick guide|Как работать',
  markers:'Rhythm marker|Отметка ритма',added:'Marker added|Метка добавлена',runner:'Press Space or tap to pause|Пробел или касание для паузы'
};
const keys={find:'⌘ K',undo:'⌘ Z',redo:'⌘ ⇧ Z',open:'⌘ O',save:'⌘ S',copy:'⌘ D',remove:'⌫',play:'Space',pause:'Space',previous:'←',next:'→',start:'Home',select:'V',handles:'E',organize:'L',timeBrush:'W',newDrawing:'D',newInk:'K',hand:'H',take:'R',perform:'I',story:'B',pen:'P',text:'T',focus:'F',cue:'M'};
if(!navigator.platform.includes('Mac'))Object.keys(keys).forEach(k=>keys[k]=keys[k].replace('⌘','Ctrl'));
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x]);
let lang=location.hash.includes('ru')?'ru':'en';
function pref(k,v) {
  try {
    if (v===undefined) return localStorage.getItem('tessera.'+k);
    if (v===null) localStorage.removeItem('tessera.'+k);
    else localStorage.setItem('tessera.'+k,v);
    return true;
  } catch { return false; }
}
lang = location.hash.includes('ru') ? 'ru' : location.hash.includes('en') ? 'en'
     : pref('language')==='ru' || (!pref('language') && navigator.language.toLowerCase().startsWith('ru')) ? 'ru':'en';
const L=(en,ru)=>lang==='ru'?ru:en;
Object.assign(dictionary,{
  fresh:'New empty scene|Новая пустая сцена', saveAs:'Download project|Скачать проект', restore:'Restore draft…|Вернуть черновик…',
  saved:'Project downloaded|Проект скачан', recover:'Restore|Восстановить', pen:'Draw a path|Нарисовать путь',
  lessTime:'Zoom out timeline|Уменьшить шкалу',moreTime:'Zoom in timeline|Увеличить шкалу',direct:'Quick start|Быстрый старт',timing:'Timing|Время',startAt:'In point|Начало',endAt:'Out point|Конец',
  backdrop:'Background|Фон', settings:'Project settings|Параметры проекта', width:'Width|Ширина',height:'Height|Высота',
  duration:'Duration, s|Длина, с',fps:'Frame rate|Кадров/с',projection:'Projection|Проекция',bpm:'Tempo, BPM|Темп, BPM',
  transparent:'Transparent|Прозрачный', bloom:'Glow|Свечение',fringe:'Fringing|Аберрация',grain:'Grain|Зерно',vignette:'Vignette|Виньетка',mirror:'Symmetry|Симметрия',
  fx:'Post effects|Эффекты кадра',editShader:'Shader code…|Код шейдера…',enterShader:'Use shader|Применить',
  shaderPermission:'Review custom shader code to enable it|Чтобы включить шейдер, проверь его код',
  gpuFX:'CPU bloom uses brightness. Per-layer glow needs WebGL 2.|На CPU свечение зависит от яркости. Для свечения отдельных слоёв нужен WebGL 2.',gpuShader:'GLSL needs WebGL 2|Для GLSL нужен WebGL 2',
  perf:'Preview quality|Качество просмотра',auto:'Automatic|Авто',full:'Full resolution|Полное',half:'Half resolution|Половина',draft:'Fast|Быстро',
  layerMenu:'Add layer|Добавить слой',create:'Create|Создать',hide:'Hide|Скрыть',show:'Show|Показать',
  lock:'Lock|Закрепить',unlock:'Unlock|Открепить',locked:'Locked|Закреплён',shape:'Shape|Форма',material:'Material|Материал',
  blend:'Blend|Наложение',palette:'Palette|Палитра',end_color:'To|До',links:'Links|Связи',count:'Copies|Копии',
  target:'Morph to|В форму',morph:'Transition|Переход',advanced:'Details|Параметры',colorTitle:'Color & light|Цвет и свет',
  instancePose:'Each copy|Каждая копия',trailTitle:'Trails & field|Следы и поле',bindingTitle:'Signals|Сигналы',bind:'Link a signal|Привязать сигнал',
  source:'Source|Источник',field:'Property|Свойство',gain:'Amount|Сила',rate:'Cycles|Циклы',edit:'Edit|Изменить',
  parent:'Follow|Следовать',pin:'Particle|Частица',path:'Guide path|Траектория',track:'Follow path|По пути',draw:'Draw path|Нарисовать',stamp:'Turn into particles|Собрать из частиц',
  sweep:'Order|Порядок',sculpt:'Particle morph…|Морфинг частиц…',stampA:'From text|Из текста',stampB:'To text|В текст',stampImage:'Image to particles|Фото из частиц',
  clearPath:'Clear path|Убрать путь', font:'Font|Шрифт',contents:'Text|Текст',shader:'Shader|Шейдер',
  shared_depth:'Shared depth|Общая глубина',depthHint:'Use one depth buffer across adjacent layers in the same space|Учитывать глубину между соседними слоями в одной системе координат',
  newInk:'Animate a drawing…|Оживить рисунок…',editInk:'Edit drawings…|Править рисунки…',inkTitle:'Drawings|Рисунки',
  newDrawing:'Draw in 3D…|Рисунок в 3D…',drawing3d:'3D drawing|Рисунок в 3D',profile_closed:'Close path|Замкнуть',
  editDrawing:'Edit drawing…|Изменить рисунок…',exportMesh:'Save mesh as OBJ|Сохранить модель OBJ',
  newShape:'Shape|Фигура',newType:'Text layer|Текст',newMesh:'3D model (OBJ)…|Модель 3D (OBJ)…',
  masking:'Mask|Маска',matte:'Source|Источник',mask_mode:'Channel|Канал',maskVisible:'Source|Источник',
  warpTitle:'Motion pins|Точки движения',warpEditor:'Animate picture…|Оживить картинку…',warp_mode:'Pin motion|Движение точек',warp_free:'Free edges|Свободные края',
  contactTitle:'Contact trail|След влияния',contact:'Brush|Кисть',contact_pin:'Brush copy|№ копии',contact_depth:'Space|Расстояние',
  contact_mode:'Response|Реакция',editBrush:'Edit brush layer|Править кисть',contactIdeas:'Add a brush…|Добавить кисть…',newContact:'Contact trail…|След влияния…',
  mattes:'Animated mask…|Анимированная маска…',editMatte:'Edit source|Изменить источник',
  newLab:'Simulations…|Симуляции…',physics:'Physics|Физика',simulation:'Model|Модель',
  lab_auto:'Time|Время',labFit:'Fit balls to contacts|Подогнать диаметр',labSeed:'New variation|Новый вариант',
  labLoop:'Play back and forth|Туда и обратно',labReverse:'Play in reverse|В обратную сторону',
  newCamera:'Camera|Камера',shot:'Camera|Камера',screen:'Overlay|Поверх',
  viewPath:'Camera moves|Движение камеры',orbitShot:'Orbit 360°|Облёт на 360°',pushShot:'Push in|Наезд',panShot:'Tracking shot|Проезд',stillShot:'Reset camera|Сброс камеры',
  decal:'Texture|Текстура',decalImage:'Add surface image…|Наложить текстуру…',
  newFilter:'Filter layers below|Фильтр нижних слоёв', liveInput:'Layers below|Нижние слои', texture:'Add shader image…|Выбрать текстуру…',
  newLetters:'3D lettering|Объёмный текст',letterFallback:'Signal Mono has no glyph for part of this text|В Signal Mono нет некоторых знаков',
  extrusion:'Extrusion|Толщина',tracking:'Tracking|Интервал',leading:'Leading|Шаг строк',
  newSvg:'SVG outlines…|Контуры SVG…',traceSvg:'Animate outlines|Оживить контуры',
  newPins:'Animate a new image…|Оживить фото…',
  newImage:'Image…|Изображение…',newShader:'Shader layer|Шейдер',moreShapes:'All shapes|Все формы',
  reset:'Reset|Сбросить',motionName:'Style|Стиль', newParticles:'Particle field|Поле частиц', new3d:'3D object|Объект 3D',
  newLines:'Connected lines|Связанные линии',accent:'Remix colors|Сменить палитру',
  audio:'Audio & captions|Звук и субтитры', importAudio:'Choose audio…|Открыть аудио…',forget:'Detach audio|Отключить аудио', mute:'Mute|Без звука', captions:'Import captions…|Импорт субтитров…', markers:'Markers|Метки', cue:'Toggle marker|Поставить или снять метку',
  sound:'Include sound|Добавить звук', clearMarks:'Clear markers|Убрать метки', removeCue:'Marker removed|Метка удалена',
  shake:'Variations|Вариации', keyEdit:'Edit key|Изменить ключ', ease:'Easing|Плавность', keyTime:'Time, s|Время, с', keyValue:'Value|Значение', value:'Value|Значение',
  prevKey:'Previous key|Предыдущий ключ',nextKey:'Next key|Следующий ключ',linkMode:'Auto key|Автоключ',
  newKey:'Add key|Новый ключ',clearKeys:'Remove curve|Убрать кривую',all:'All|Все',cancel:'Cancel|Отмена',
  title:'Name|Название',quality:'Quality|Качество',preview:'Preview|Просмотр',format:'Format|Формат',range:'Range|Интервал',render:'Render|Создать',png:'PNG frame|Кадр PNG',zip:'PNG sequence|Кадры PNG',html:'Interactive HTML|Интерактивный HTML',
  notSupported:'Unavailable|Недоступно',stop:'Stop|Стоп',download:'Download|Скачать',include:'Include|Добавить',done:'Done|Готово',
  retry:'Try again|Повторить',save:'Save|Сохранить',studio:'Studio|Студия',shortcuts:'Keyboard shortcuts|Клавиши',
  badFile:'Could not open file|Не удалось открыть файл',empty:'Empty scene|Пустая сцена',notes:'Notes|Заметки',
  suggest:'Try a template|Открыть сцену',recoverHint:'Restore your last edit|Вернуть последние изменения',restart:'Restart|Сначала',
  timeline:'Timeline|Шкала времени',in:'Start, s|Начало, с',out:'End, s|Конец, с',file:'File|Файл',
  layers:'Layers|Слои',parentOff:'Independent|Независимо', more:'Layer actions|Действия со слоем'
});
const optionRU={
  traces:'Пружина|Появление|Исчезновение|Переворот|Разлёт|Блик',
  warps:'Покачивание|Туда-обратно|Орбита|Вручную|Рябь',
  contacts:'Раздвинуть|Увлечь за собой|Приподнять|Подсветить|Проявить|Стереть',
  masks:'Альфа|Яркость|Инверсия альфы|Инверсия яркости',
  sweeps:'По номерам|По горизонтали|По вертикали|В глубину|От центра|Вразброс',
  simulations:'Нет|Шарики|Бильярд|Ткань на ветру|Струна|Косяк рыб|Гравитация',
  entrances:'Нет|Печать|Подъём|Створки|Орбита|Сборка|Волна|Молния|Пролёт|Рулетка',
  units:'Буквы|Слова|Строки',
  shapes:'Прямоугольник|Диск|Кольцо|Треугольник|Шестиугольник|Звезда|Сердце|Ромб|Куб|Сфера|Цилиндр|Конус|Тор|Октаэдр|Икосаэдр|Узел|Лента Мёбиуса|Рельеф|Текст|Изображение|Шейдер|Модель OBJ|Камера|Объёмный текст|Трубка|Тело вращения|Объёмный контур|Рисунок от руки',
  layouts:'Одна точка|Кольцо|Сетка|Линия|Спираль|Филлотаксис|Сфера|Тор|Винтовая линия|Волна|Лиссажу|Сердце|Облако|По контуру|Трилистник|Роза|Тоннель|Мёбиус|Куб|Маятники|Ракушка|Двойная спираль|Кольца Хопфа|Бабочка|Галактика|Гильберт|Снежинка|Корона|Вихрь|Папоротник',
  motions:'Покой|Орбита|Пульс|Кувырок|Волна|Скручивание|Стая|Рябь|Качели|Фонтан|Взрыв|Трепет|Сгиб|Прилив|Механизм|Прыжки|Пролёт|Погоня|Лента|Рассеивание|Сердцебиение|Вихрь|Проявление|Конвейер|Оборот|Дыхание|Прорисовка',
  eases:'Равномерно|Плавно|Ступень|Разгон|Торможение|Разгон и стоп|Инерция|Отскок|Пружина|Синус|Экспонента|4 шага|8 шагов|Шёлк|Упруго|Щелчок|Кривая Безье',
  signals:'Доля BPM|Бас|Середина|Верх|Громкость|Курсор X|Курсор Y|Нажатие|Синус|Треугольник|Пила|Прямоугольник|Шум|Метки',
  materials:'Плоский|Сатин|Хром|Стекло|Каркас|Нормали|Тушь',connections:'Нет|Цепочка|Петля|Лучи|Через шаг|Сетка|Стежки',
  blends:'Обычное|Сложение|Умножение|Экран',modes:'Вручную|Цикл|Волна|Каскад|Случайно',
  palettes:'Градиент|Чередование|Полосы|Пульс|Случайная|Спектр|Сплошной'
};
const optionEN={sketch:'Ink drawing',solid:'Solid drawing',drawOn:'Draw on',turntable:'Turntable',breathe:'Breathe',tube:'Tube',lathe:'Lathe',luma:'Luminance',alphaInvert:'Inverted alpha',lumaInvert:'Inverted luminance',inDepth:'Front to back',outward:'From center',sequence:'By index',cloth:'Wind cloth',school:'Fish school',string:'Plucked string',glyph:'Characters',orbitIn:'Orbit',scatterIn:'Assemble',waveIn:'Wave',flyIn:'Fly through',rollIn:'Roll',hinge:'Hinges',letters:'3D lettering',bezier:'Cubic Bézier',rect:'Rectangle',mobius:'Möbius',lissajous:'Lissajous',dna:'DNA',hopf:'Hopf rings',mesh:'OBJ mesh',
  heartbeats:'Heartbeat',normal:'Normal',inOut:'Ease in & out',in:'Ease in',out:'Ease out',expo:'Exponential',step4:'4 steps',
  step8:'8 steps',snap:'Snap',quint:'Smoother',pointerX:'Pointer X',pointerY:'Pointer Y',low:'Bass',mid:'Mids',high:'Treble',
  level:'Volume',cue:'Markers',beat:'Tempo',press:'Pointer press',path:'Custom path',ortho:'Orthographic'};
function optionLabel(group,v) {
  const values=C[group] || [];
  if(group==='traces'&&lang!=='ru')return {spring:'Spring',arrive:'Arrive',leave:'Leave',turn:'Flip',scatter:'Scatter',glint:'Glint'}[v]||v;
  if(group==='contacts'&&lang!=='ru')return {part:'Part the field',drag:'Pull along',lift:'Lift',light:'Illuminate',reveal:'Reveal',erase:'Erase'}[v]||v;
  if(group==='units'&&lang!=='ru')return {glyph:'Characters',word:'Words',line:'Lines'}[v]||v;
  const i=values.indexOf(v);
  if(lang==='ru' && i>=0 && optionRU[group]) return optionRU[group].split('|')[i];
  return optionEN[v] || (v[0]?.toUpperCase()+v.slice(1));
}
function tr(id) {
  if (Object.hasOwn(dictionary,id)) {
    const pair = dictionary[id].split('|');
    return lang==='ru' && pair.length>1 ? pair[1] : pair[0];
  }
  if (Object.hasOwn(C.controls,id)) return C.controls[id][lang==='ru'?5:4];
  return id;
}
function label(id){return tr(id)+(keys[id]?'  '+keys[id]:'');}
function attr(id){return 'title="'+esc(label(id))+'" aria-label="'+esc(tr(id))+'"';}
function btn(action,glyph,sz=17){return '<button type="button" data-go="'+action+'" '+attr(action)+'>'+icon(glyph,sz)+'</button>';}
const glyphs={letters:'letters',camera:'camera',disc:'circle',ring:'torus',rect:'tile',star:'spark',hexagon:'grid',heart:'flower',triangle:'pyramid',diamond:'diamond',
  sketch:'nib',tube:'wave',lathe:'torus',solid:'cube3d',cube:'box',mesh:'box',sphere:'sphere',cone:'pyramid',octahedron:'diamond',icosahedron:'box',torus:'torus',cylinder:'torus',knot:'orbit',
  mobius:'wave',surface:'grid',text:'text',shader:'shader',image:'image'};
function glyph(l){return l.size===0 && l.links!=='none' ? 'line' : glyphs[l.shape]||'circle';}
