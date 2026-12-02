const runtimes = new Map();
let runtimeQueue = Promise.resolve();

function configureRuntime(spine) {
  // Spine 3.8 and 4.0 use the normal RGB destination factor for screen.
  const converter = (spine.webgl ?? spine).WebGLBlendModeConverter;
  if (!converter) return;
  const destination = converter.getDestGLBlendMode;
  converter.getDestGLBlendMode = mode => mode === spine.BlendMode.Screen ?
    WebGLRenderingContext.ONE_MINUS_SRC_COLOR : destination.call(converter, mode);
}

export function runtime(version) {
  if (!runtimes.has(version)) {
    const load = runtimeQueue.then(() => new Promise((resolve, reject) => {
      window.spine = undefined;
      const script = document.createElement('script');
      script.src = '/runtime/' + version + '.js';
      script.onload = () => {
        script.remove();
        if (window.spine?.SkeletonJson) {
          configureRuntime(window.spine);
          resolve(window.spine);
        } else reject(new Error('Spine ' + version + ' Runtime 无法初始化。'));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('无法加载 Spine ' + version + ' Runtime。'));
      };
      document.head.append(script);
    }));
    runtimes.set(version, load);
    runtimeQueue = load.catch(() => runtimes.delete(version));
  }
  return runtimes.get(version);
}

export function frameCount(duration, fps) {
  // Spine stores timeline times as seconds. Tolerate floating-point noise at exact frame boundaries.
  return Math.max(1, Math.ceil(duration * fps - 1e-6));
}

function pagesIn(text) {
  return text.trim().split(/\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*/).flatMap(section => {
    const lines = section.split(/\r?\n/).map(line => line.trim());
    const header = lines.findIndex(line => line && !line.includes(':'));
    if (header < 0) return [];
    const properties = lines.slice(header + 1);
    const firstRegion = properties.findIndex(line => !line.includes(':'));
    const pageFields = firstRegion < 0 ? properties : properties.slice(0, firstRegion);
    return [{ name: lines[header], pma: pageFields.some(line => /^pma:\s*true$/i.test(line)) }];
  });
}

export async function atlasPages(version, text) {
  text = text.replace(/^\uFEFF/, '');
  if (version === '3.8' || !version) return pagesIn(text);
  const spine = await runtime(version);
  return new spine.TextureAtlas(text).pages;
}

function configureTransparentBlending(renderer, gl, spine, version) {
  const batcher = renderer.batcher;
  const setBlendMode = batcher.setBlendMode;
  const { Additive, Multiply, Screen } = spine.BlendMode;

  // Additive batching encodes light with zero alpha for a live framebuffer.
  // Keep the additive slot's coverage so the browser can encode it as PNG.
  renderer.skeletonRenderer.pmaAdditiveBatching = false;
  batcher.setBlendMode = function (mode, alpha, destination) {
    // The runtime flushes pending geometry with its previous blend state.
    setBlendMode.apply(this, arguments);
    let sourceRgb = gl.ONE;
    let destRgb = gl.ONE_MINUS_SRC_ALPHA;
    if (version === '3.8' || version === '4.0') {
      sourceRgb = mode;
      destRgb = version === '3.8' ? alpha : destination;
    } else if (mode === Additive) destRgb = gl.ONE;
    else if (mode === Multiply) sourceRgb = gl.DST_COLOR;
    else if (mode === Screen) destRgb = gl.ONE_MINUS_SRC_COLOR;

    // Multiply tints pixels already drawn and leaves their coverage intact.
    // Screen uses source-over coverage, independently of its RGB factors.
    const multiply = sourceRgb === gl.DST_COLOR;
    gl.blendFuncSeparate(sourceRgb, destRgb, multiply ? gl.ZERO : gl.ONE,
      multiply || destRgb === gl.ONE ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
  };
}

export class SpineRenderer {
  static async create(canvas, version, skeletonData, atlasText, readPage, alphaMode) {
    const spine = await runtime(version);
    const player = new SpineRenderer(canvas, spine, version);
    try {
      await player.load(skeletonData, atlasText.replace(/^\uFEFF/, ''), readPage, alphaMode);
      return player;
    } catch (error) {
      player.dispose();
      throw error;
    }
  }

  constructor(canvas, spine, version) {
    this.canvas = canvas;
    this.spine = spine;
    this.legacy = version === '3.8';
    this.is43 = version === '4.3';
    this.physics = spine.Physics;
    this.textures = new Map();
    this.bitmaps = [];
    this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true }) ||
      canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!this.gl) throw new Error('浏览器无法启用 WebGL。请检查浏览器的图形加速设置。');
    const webgl = this.legacy ? spine.webgl : spine;
    this.GLTexture = webgl.GLTexture;
    this.context = new webgl.ManagedWebGLRenderingContext(this.gl);
    this.renderer = new webgl.SceneRenderer(canvas, this.context);
    configureTransparentBlending(this.renderer, this.gl, spine, version);
    this.offset = new spine.Vector2();
    this.size = new spine.Vector2();
    this.vertices = [];
    this.clipper = this.physics ? new spine.SkeletonClipping() : null;
  }

  async load(skeletonData, atlasText, readPage, alphaMode) {
    const modernAtlas = this.legacy ? null : new this.spine.TextureAtlas(atlasText);
    const pages = modernAtlas?.pages ?? pagesIn(atlasText);
    if (!pages.length) throw new Error('图集没有声明任何图片。');
    const maxTexture = this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE);
    for (const page of pages) {
      const blob = await readPage(page.name);
      const pma = alphaMode === 'pma' || (alphaMode === 'auto' && page.pma);
      let bitmap;
      try {
        bitmap = await createImageBitmap(blob, { premultiplyAlpha: pma ? 'none' : 'premultiply', colorSpaceConversion: 'none' });
      } catch {
        throw new Error('无法解码图集图片 ' + page.name);
      }
      this.bitmaps.push(bitmap);
      if (bitmap.width > maxTexture || bitmap.height > maxTexture) {
        throw new Error('图集图片超出当前电脑的 WebGL 尺寸上限：' + page.name);
      }
      // The decoded pixels already use premultiplied alpha in both atlas modes.
      const texture = this.is43 ? new this.GLTexture(this.context, bitmap, true) :
        new this.GLTexture(this.context, bitmap);
      this.textures.set(page.name, texture);
      if (modernAtlas) page.setTexture(texture);
    }
    // The 3.8 atlas parser predates the optional pma field.
    const atlas = modernAtlas ?? new this.spine.TextureAtlas(
      atlasText.replace(/^[ \t]*pma:[ \t]*(?:true|false)[ \t]*\r?\n/gim, ''),
      name => this.textures.get(name));
    const binary = skeletonData instanceof Uint8Array;
    const Reader = binary ? this.spine.SkeletonBinary : this.spine.SkeletonJson;
    const reader = new Reader(new this.spine.AtlasAttachmentLoader(atlas));
    try {
      this.data = reader.readSkeletonData(skeletonData);
    } catch (error) {
      if (binary && error instanceof RangeError) throw new Error('无法读取 Spine 二进制数据，文件可能已损坏或未完整导出。');
      throw error;
    }
    this.animations = this.data.animations;
    if (!this.animations.length) throw new Error('骨骼数据中没有可导出的动画。');
  }

  start(animation, skin) {
    this.skeleton = new this.spine.Skeleton(this.data);
    if (skin) this.skeleton.setSkinByName(skin);
    if (this.is43) this.skeleton.setupPose();
    else this.skeleton.setToSetupPose();
    this.state = new this.spine.AnimationState(new this.spine.AnimationStateData(this.data));
    this.state.setAnimation(0, animation.name, false);
    this.time = 0;
  }

  sample(time) {
    const step = time - this.time;
    this.skeleton.update?.(step);
    this.state.update(step);
    this.state.apply(this.skeleton);
    if (this.physics) this.skeleton.updateWorldTransform(this.physics.update);
    else this.skeleton.updateWorldTransform();
    this.time = time;
  }

  async measure(animation, skin, fps, count, signal) {
    this.start(animation, skin);
    let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
    for (let frame = 0; frame < count; frame++) {
      if (frame % 120 === 0) {
        if (frame) await new Promise(resolve => setTimeout(resolve, 0));
        signal?.throwIfAborted();
      }
      this.sample(frame / fps);
      this.skeleton.getBounds(this.offset, this.size, this.vertices, this.clipper);
      if (Number.isFinite(this.offset.x) && Number.isFinite(this.offset.y) &&
          Number.isFinite(this.size.x) && Number.isFinite(this.size.y) &&
          this.size.x > 0 && this.size.y > 0) {
        left = Math.min(left, this.offset.x);
        bottom = Math.min(bottom, this.offset.y);
        right = Math.max(right, this.offset.x + this.size.x);
        top = Math.max(top, this.offset.y + this.size.y);
      }
    }
    if (!(right > left && top > bottom)) {
      return { x: 0, y: 0, width: 1, height: 1 };
    }
    return { x: (left + right) / 2, y: (bottom + top) / 2, width: right - left, height: top - bottom };
  }

  draw(bounds, scale, width, height) {
    const gl = this.gl;
    if (gl.isContextLost()) throw new Error('WebGL 上下文已丢失，请重新导入。');
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) {
      throw new Error('当前电脑无法创建此尺寸的画布，请降低导出分辨率。');
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const camera = this.renderer.camera;
    camera.position.set(bounds.x, bounds.y, 0);
    camera.viewportWidth = width;
    camera.viewportHeight = height;
    camera.zoom = 1 / scale;
    this.renderer.begin();
    if (this.is43) this.renderer.drawSkeleton(this.skeleton);
    else this.renderer.drawSkeleton(this.skeleton, true);
    this.renderer.end();
  }

  maxCanvas() {
    const gl = this.gl;
    const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    return Math.min(8192, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...viewport);
  }

  dispose() {
    this.renderer.dispose();
    for (const texture of this.textures.values()) texture.dispose();
    for (const bitmap of this.bitmaps) bitmap.close();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
