// The text-to-triangles conversion is shared with the native renderer. Only
// encoding text, copying the final buffer and localizing errors happen here.
(function (T) {
  'use strict';
  const maxBytes=32000000, maxTriangles=100000;
  const ru=[
    'Некорректный OBJ',
    'файл больше 32 000 000 байт',
    'нужна конечная координата в допустимом диапазоне',
    'индекс вершины, UV или нормали не найден',
    'проверь формат грани',
    'в грани должно быть от 3 до 256 вершин',
    'грань вырождена или пересекает себя',
    'в модели больше 100 000 треугольников',
    'в таблице больше 300 000 записей',
    'нет полигональных граней',
    'некорректная группа сглаживания',
    'слишком сложная грань для триангуляции',
    'неверное число координат вершины, UV или нормали',
    'точности сетки не хватает при таком масштабе'
  ];
  class ObjError extends Error {
    constructor(line,code,english) {
      const russian=globalThis.document?.documentElement?.lang?.startsWith('ru');
      const place=line?' '+(russian?'строка ':'line ')+line:'';
      super('OBJ'+place+' · '+(russian?(ru[code]||ru[0]):english));
      this.name='ObjError';
      this.line=line;
      this.code=code;
    }
  }

  function decodeObj(text,motion) {
    if (typeof text!=='string') throw new TypeError('Expected OBJ text');
    if (text.length>maxBytes) throw new ObjError(0,1,'source exceeds 32,000,000 bytes');
    const source=new TextEncoder().encode(text);
    if (source.length>maxBytes) throw new ObjError(0,1,'source exceeds 32,000,000 bytes');
    const owns=!motion;
    if (owns) motion=new T.Motion(T.project({layers:[]}));
    const e=motion.e;
    const before=e.memory.buffer;
    const inputSize=Math.ceil(source.length/16)*16+128;
    let input=0;
    try {
      input=e.blood_alloc(inputSize,16)>>>0;
      if (!input) throw new RangeError('OBJ input buffer');
      const issue=input+inputSize-128;
      new Uint8Array(e.memory.buffer,input,source.length).set(source);
      // A typical file includes vertices and face references. Dense n-gons
      // need a larger buffer, in which case Blood reports the exact size.
      let capacity=Math.min(maxTriangles,Math.max(4,Math.ceil(source.length/30)))*3;
      for (;;) {
        const bytes=capacity*32;
        const output=e.blood_alloc(bytes,16)>>>0;
        if (!output) throw new RangeError('OBJ vertex buffer');
        try {
          const count=e.tm_obj(input,source.length,output,capacity*8,issue,2)>>>0;
          if (!count) {
            const [line,code]=new Uint32Array(e.memory.buffer,issue,2);
            const size=e.tm_obj_error(code,issue,128);
            const message=new TextDecoder().decode(new Uint8Array(e.memory.buffer,issue,size));
            throw new ObjError(line,code,message);
          }
          if (count>maxTriangles*3 || count%3) throw new RangeError('OBJ triangle count');
          if (count<=capacity) return new Float32Array(e.memory.buffer,output,count*8).slice();
          // A retry only happens for dense input. Keep the allocation size
          // of this iteration intact for the finally block.
          capacity=count;
        } finally {
          e.blood_free(output,bytes);
        }
      }
    } finally {
      if (input) e.blood_free(input,inputSize);
      if (owns) motion.dispose();
      else if (e.memory.buffer!==before) motion.refresh();
    }
  }
  Object.assign(T,{decodeObj,ObjError});
})(globalThis.Tessera);
