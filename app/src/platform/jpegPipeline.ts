// Быстрая сборка страниц PDF: главный поток рисует, фоновые потоки сжимают страницы в JPEG.
// Рисование следующей страницы не ждёт сжатия предыдущей; готовые страницы отдаются строго по порядку.

export interface PipelineOptions {
  /** Сколько нарисованных, но ещё не сжатых страниц держать в памяти. */
  limit: number;
  /** true — прекратить работу (пользователь закрыл предпросмотр). */
  cancelled?: () => boolean;
}

/** Рисует count страниц и сжимает их параллельно. Возвращает все страницы или null после отмены. */
export async function encodeInOrder<T, R>(
  count: number,
  draw: (i: number) => Promise<T>,
  encode: (page: T, i: number) => Promise<R>,
  onReady: (result: R, i: number) => void,
  opts: PipelineOptions
): Promise<R[] | null> {
  const stopped = () => !!opts.cancelled && opts.cancelled();
  const results: R[] = [], done = new Map<number, R>(), active = new Set<Promise<void>>();
  let failure: { err: unknown } | null = null;
  const check = () => { if(failure) throw failure.err; };
  for(let i = 0; i < count; i++){
    while(active.size >= opts.limit) await Promise.race(active);
    check();
    if(stopped()) return null;
    const page = await draw(i);
    const job: Promise<void> = encode(page, i).then(r => {
      done.set(i, r);
      while(done.has(results.length) && !stopped()){
        const k = results.length, ready = done.get(k) as R;
        done.delete(k);
        results.push(ready);
        onReady(ready, k);
      }
    }).catch(err => { failure = failure || { err }; }).finally(() => { active.delete(job); });
    active.add(job);
  }
  await Promise.all(active);
  check();
  return stopped() ? null : results;
}

export interface EncodedJpeg { data: Uint8Array; w: number; h: number; }
type Encode = (canvas: HTMLCanvasElement) => Promise<EncodedJpeg>;
export interface JpegEncoder { encode: Encode; close(): void; }

const WORKER_CODE = `onmessage = async e => {
  const { id, bmp, q } = e.data;
  try{
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, 0, 0);
    bmp.close();
    const b = await c.convertToBlob({ type:'image/jpeg', quality:q });
    const buf = await b.arrayBuffer();
    postMessage({ id, buf }, [buf]);
  }catch(err){ postMessage({ id, error:String(err) }); }
};`;

/**
 * Сжатие в фоновых потоках. fallback — обычное сжатие в главном потоке: для старых WebView
 * (нет OffscreenCanvas) и на случай, если поток не запустился или вернул ошибку.
 */
export function createJpegEncoder(quality: number, workers: number, fallback: Encode): JpegEncoder {
  if(typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined')
    return { encode: fallback, close(){ /* потоков нет */ } };

  const pool: Worker[] = [];
  const waiting = new Map<number, { resolve: (b: ArrayBuffer) => void; reject: (e: Error) => void }>();
  let next = 0, broken = false, closed = false, url = '';
  const fail = () => {
    broken = true;
    waiting.forEach(w => w.reject(new Error('worker')));
    waiting.clear();
  };
  try{
    url = URL.createObjectURL(new Blob([WORKER_CODE], { type:'text/javascript' }));
    for(let i = 0; i < workers; i++){
      const w = new Worker(url);
      w.onmessage = (e: MessageEvent<{ id: number; buf?: ArrayBuffer; error?: string }>) => {
        const job = waiting.get(e.data.id);
        if(!job) return;
        waiting.delete(e.data.id);
        if(e.data.buf) job.resolve(e.data.buf); else job.reject(new Error(e.data.error || 'worker'));
      };
      w.onerror = fail;
      pool.push(w);
    }
  }catch{ broken = true; }

  return {
    async encode(canvas){
      if(!broken){
        try{
          const bmp = await createImageBitmap(canvas);
          const id = next++;
          const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
            waiting.set(id, { resolve, reject });
            pool[id % pool.length].postMessage({ id, bmp, q:quality }, [bmp]);
          });
          return { data:new Uint8Array(buf), w:canvas.width, h:canvas.height };
        }catch(err){
          if(closed) throw err;                          // сборку отменили — пересжимать незачем
          console.warn('Фоновое сжатие недоступно', err);
          broken = true;
        }
      }
      return fallback(canvas);
    },
    close(){
      closed = true;
      fail();
      pool.forEach(w => w.terminate());
      if(url) URL.revokeObjectURL(url);
    }
  };
}
