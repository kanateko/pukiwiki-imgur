// pukiwiki-plugin-imgur TypeScript Logic
export { };

/**
 * Minified CSS content injected by esbuild
 */
declare const __MINIFIED_CSS__: string;

declare global {
  interface Window {
    pluginImgurQueue?: any[];
    pluginImgurInit?: () => void;
  }
}

if (!document.getElementById('plugin_imgur_style')) {
  const style = document.createElement('style');
  style.id = 'plugin_imgur_style';
  style.textContent = __MINIFIED_CSS__;
  document.head.appendChild(style);
}

interface ImgurOptions {
  mediaId: string;
  encodedId: string;
  inline: boolean;
  disableLink: boolean;
  mediaStyle?: string;
  mediaClasses?: string;
  caption?: string;
  album?: boolean;
  modalId?: string;
  containerId: string;
}

interface ZoomState {
  scale: number;
  baseWidth: number;
  baseHeight: number;
  lastScale: number;
  pointers: { [key: number]: { x: number; y: number } };
  pinchStartDistance: number;
  pinchStartScale: number;
  dragPointerId: number | null;
  dragStartX: number;
  dragStartY: number;
  dragStartScrollLeft: number;
  dragStartScrollTop: number;
  dragging: boolean;
}

class ImgurPlugin {
  private static instances: Map<string, ImgurPlugin> = new Map();
  private container: HTMLElement;
  private options: ImgurOptions;

  constructor(options: ImgurOptions) {
    const el = document.getElementById(options.containerId);
    if (!el) throw new Error(`Container not found: ${options.containerId}`);
    this.container = el;
    this.options = options;
    this.init();
  }

  private init(): void {
    const lazyState = this.container.getAttribute('data-plugin-imgur-lazy-state');
    if (lazyState === 'loading' || lazyState === 'loaded') return;

    this.hydrate();
  }

  private hydrate(): void {
    this.container.setAttribute('data-plugin-imgur-lazy-state', 'loading');

    if (this.options.album) {
      this.loadAlbum();
      return;
    }

    const query = 'plugin=imgur&mode=detect&id=' + encodeURIComponent(this.options.mediaId);
    fetch('?' + query, { credentials: 'same-origin' })
      .then(res => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(data => this.renderMedia(data))
      .catch(() => this.showError());
  }

  private renderMedia(payload: any): void {
    if (!payload || payload.status !== 'ok') {
      this.showError();
      return;
    }

    let mediaType = payload.mediaType?.toLowerCase();
    if (mediaType === 'album') {
      this.loadAlbum();
      return;
    }

    const extension = payload.extension?.toLowerCase();
    if (!extension || (mediaType !== 'image' && mediaType !== 'video' && mediaType !== 'gifv')) {
      this.showError();
      return;
    }

    if (mediaType === 'gifv') mediaType = 'video';

    const mediaUrl = `https://i.imgur.com/${this.options.encodedId || encodeURIComponent(this.options.mediaId)}.${extension}`;
    const slot = this.container.querySelector('[data-plugin-imgur-media-slot]');
    if (!slot) return;

    if (mediaType === 'image') {
      this.renderImage(mediaUrl, slot);
    } else {
      this.renderVideo(mediaUrl, slot);
    }
  }

  private loadAlbum(): void {
    const query = 'plugin=imgur&mode=album&id=' + encodeURIComponent(this.options.mediaId);
    fetch('?' + query, { credentials: 'same-origin' })
      .then(res => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(data => this.renderAlbum(data))
      .catch(() => this.showError());
  }

  private renderAlbum(payload: any): void {
    const items = Array.isArray(payload?.items) ? payload.items.filter((item: any) =>
      typeof item?.url === 'string' && (item.mediaType === 'image' || item.mediaType === 'video')
    ) : [];
    if (payload?.status !== 'ok' || items.length === 0) {
      this.showError();
      return;
    }

    const slideshow = document.createElement('span');
    slideshow.className = 'plugin-imgur-album' + (this.options.mediaClasses ? ' ' + this.options.mediaClasses : '');
    if (this.options.mediaStyle) slideshow.setAttribute('style', this.options.mediaStyle);
    const viewportWidth = Number(payload.width);
    const viewportHeight = Number(payload.height);
    if (viewportWidth > 0 && viewportHeight > 0) {
      slideshow.style.aspectRatio = `${viewportWidth} / ${viewportHeight}`;
    }
    const albumModalId = `${this.options.containerId}-album-modal`;

    const previous = document.createElement('button');
    previous.type = 'button';
    previous.className = 'plugin-imgur-album__control plugin-imgur-album__control--previous';
    previous.setAttribute('aria-label', '前の画像');
    previous.textContent = '‹';

    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'plugin-imgur-album__control plugin-imgur-album__control--next';
    next.setAttribute('aria-label', '次の画像');
    next.textContent = '›';

    const viewport = document.createElement('span');
    viewport.className = 'plugin-imgur-album__viewport';
    const hasFixedHeight = this.options.mediaStyle?.includes('height:') ?? false;
    if (hasFixedHeight) viewport.style.height = '100%';
    const counter = document.createElement('span');
    counter.className = 'plugin-imgur-album__counter';

    let index = 0;
    const update = () => {
      const item = items[index];
      viewport.replaceChildren();
      const media = item.mediaType === 'video' ? document.createElement('video') : document.createElement('img');
      media.className = 'plugin-imgur-album__media';
      if (hasFixedHeight) media.style.height = '100%';
      if (media instanceof HTMLVideoElement) {
        media.controls = true;
        media.playsInline = true;
        media.preload = 'metadata';
      } else {
        media.alt = '';
        media.loading = 'lazy';
        if (!this.options.disableLink) {
          media.tabIndex = 0;
          media.setAttribute('role', 'button');
          media.setAttribute('aria-label', '画像を拡大表示');
          const openImage = () => {
            document.getElementById(albumModalId)?.remove();
            document.body.appendChild(this.buildModal(albumModalId, item.url));
            ImgurPlugin.openModal(albumModalId, '');
          };
          media.addEventListener('click', openImage);
          media.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openImage();
            }
          });
        }
      }
      media.src = item.url;
      media.addEventListener('load', () => {
        this.container.setAttribute('data-plugin-imgur-lazy-state', 'loaded');
        this.removeSpinner();
      }, { once: true });
      media.addEventListener('loadeddata', () => {
        this.container.setAttribute('data-plugin-imgur-lazy-state', 'loaded');
        this.removeSpinner();
      }, { once: true });
      media.addEventListener('error', () => this.showError(), { once: true });
      viewport.appendChild(media);
      counter.textContent = `${index + 1} / ${items.length}`;
      previous.disabled = items.length < 2;
      next.disabled = items.length < 2;
    };

    previous.addEventListener('click', () => {
      index = (index - 1 + items.length) % items.length;
      update();
    });
    next.addEventListener('click', () => {
      index = (index + 1) % items.length;
      update();
    });

    slideshow.append(previous, viewport, next, counter);
    update();

    const slot = this.container.querySelector('[data-plugin-imgur-media-slot]');
    if (!slot) return;
    let replacement: HTMLElement = slideshow;
    if (this.options.caption) replacement = this.buildCaptionWrapper(slideshow);
    slot.parentNode?.replaceChild(replacement, slot);
  }

  private renderImage(mediaUrl: string, slot: Element): void {
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    if (this.options.mediaStyle) img.setAttribute('style', this.options.mediaStyle);
    if (this.options.mediaClasses) img.className = this.options.mediaClasses;

    img.onload = () => {
      this.container.setAttribute('data-plugin-imgur-lazy-state', 'loaded');
      this.removeSpinner();
    };
    img.onerror = () => this.showError();
    img.src = mediaUrl;

    let replacement: HTMLElement = img;
    if (!this.options.disableLink && this.options.modalId) {
      const trigger = document.createElement('a');
      trigger.href = '#';
      trigger.id = this.options.modalId + '-trigger';
      trigger.className = 'plugin-imgur-modal-trigger';
      trigger.setAttribute('data-plugin-imgur-open', this.options.modalId);
      trigger.appendChild(img);
      replacement = trigger;

      const modalElement = this.buildModal(this.options.modalId, mediaUrl);
      const modalSlot = this.container.querySelector('[data-plugin-imgur-modal-slot]');
      modalSlot?.remove();
      document.body.appendChild(modalElement);
    }

    if (this.options.caption) {
      replacement = this.buildCaptionWrapper(replacement);
    }

    slot.parentNode?.replaceChild(replacement, slot);
  }

  private renderVideo(mediaUrl: string, slot: Element): void {
    const video = document.createElement('video');
    video.controls = true;
    video.playsInline = true;
    (video as any).preload = 'metadata';
    if (this.options.mediaStyle) video.setAttribute('style', this.options.mediaStyle);
    if (this.options.mediaClasses) video.className = this.options.mediaClasses;
    video.appendChild(document.createTextNode('Your browser does not support the video tag.'));

    video.onloadeddata = () => {
      this.container.setAttribute('data-plugin-imgur-lazy-state', 'loaded');
      this.removeSpinner();
    };
    video.onerror = () => this.showError();
    video.src = mediaUrl;

    slot.parentNode?.replaceChild(video, slot);
  }

  private buildModal(modalId: string, mediaUrl: string): HTMLSpanElement {
    const container = document.createElement('span');
    container.id = modalId;
    container.className = 'plugin-imgur-modal';
    container.setAttribute('role', 'dialog');
    container.setAttribute('aria-modal', 'true');
    container.setAttribute('aria-hidden', 'true');
    container.style.display = 'none';

    const overlay = document.createElement('span');
    overlay.className = 'plugin-imgur-modal__overlay';
    overlay.setAttribute('data-plugin-imgur-close', modalId);
    overlay.setAttribute('aria-hidden', 'true');

    const content = document.createElement('span');
    content.className = 'plugin-imgur-modal__content';
    content.setAttribute('role', 'document');

    const close = document.createElement('a');
    close.href = '#';
    close.className = 'plugin-imgur-modal__close';
    close.setAttribute('data-plugin-imgur-close', modalId);
    close.setAttribute('aria-label', 'Close');
    close.setAttribute('data-plugin-imgur-focus', 'true');
    close.textContent = '×';

    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.src = mediaUrl;
    image.className = 'plugin-imgur-modal__image';

    content.appendChild(close);
    content.appendChild(image);

    container.appendChild(overlay);
    container.appendChild(content);

    return container;
  }

  private static ensureZoomInitialized(modal: HTMLElement): void {
    if ((modal as any)._pluginImgurZoomState) return;

    const image = modal.querySelector('.plugin-imgur-modal__image') as HTMLImageElement;
    const content = modal.querySelector('.plugin-imgur-modal__content') as HTMLElement;
    if (!image || !content) return;

    const state = {
      scale: 1,
      baseWidth: 0,
      baseHeight: 0,
      lastScale: 1,
      pointers: {} as Record<number, { x: number, y: number }>,
      pinchStartDistance: 0,
      pinchStartScale: 1,
      dragPointerId: null as number | null,
      dragStartX: 0,
      dragStartY: 0,
      dragStartScrollLeft: 0,
      dragStartScrollTop: 0,
      dragging: false
    };

    const updateBaseSize = () => {
      if (state.baseWidth && state.baseHeight) return;
      const rect = image.getBoundingClientRect();
      state.baseWidth = rect.width || image.naturalWidth;
      state.baseHeight = rect.height || image.naturalHeight;
    };

    const applyScale = () => {
      updateBaseSize();
      if (!state.baseWidth) return;

      // Calculate max scale: larger of full screen or 2x original size
      const screenMax = Math.max(window.innerWidth / state.baseWidth, window.innerHeight / state.baseHeight);
      const naturalMax = (image.naturalWidth / state.baseWidth) * 2;
      const maxScale = Math.max(2, screenMax, naturalMax);

      state.scale = Math.max(1, Math.min(state.scale, maxScale));

      if (state.scale <= 1) {
        image.style.width = '';
        image.style.height = '';
        image.style.maxWidth = '';
        image.style.maxHeight = '';
        content.scrollLeft = 0;
        content.scrollTop = 0;
        state.dragging = false;
      } else {
        const previousScale = state.lastScale || 1;
        const centerX = content.scrollLeft + (content.clientWidth / 2);
        const centerY = content.scrollTop + (content.clientHeight / 2);

        image.style.maxWidth = 'none';
        image.style.maxHeight = 'none';
        image.style.width = (state.baseWidth * state.scale) + 'px';
        image.style.height = (state.baseHeight * state.scale) + 'px';

        const ratio = state.scale / previousScale;
        content.scrollLeft = (centerX * ratio) - (content.clientWidth / 2);
        content.scrollTop = (centerY * ratio) - (content.clientHeight / 2);
      }

      state.lastScale = state.scale;
      image.style.cursor = state.scale > 1 ? (state.dragging ? 'grabbing' : 'grab') : 'zoom-in';
    };

    image.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY / 400);
      state.scale *= factor;
      applyScale();
    }, { passive: false });

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      try {
        image.setPointerCapture(e.pointerId);
      } catch (err) {}

      state.pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      const keys = Object.keys(state.pointers);

      if (keys.length === 1 && state.scale > 1) {
        state.dragPointerId = e.pointerId;
        state.dragStartX = e.clientX;
        state.dragStartY = e.clientY;
        state.dragStartScrollLeft = content.scrollLeft;
        state.dragStartScrollTop = content.scrollTop;
        state.dragging = true;
        e.preventDefault();
      } else if (keys.length === 2) {
        const pts = Object.values(state.pointers);
        state.pinchStartDistance = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        state.pinchStartScale = state.scale;
        state.dragging = false;
      }
      image.style.cursor = state.scale > 1 ? 'grabbing' : 'zoom-in';
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!state.pointers[e.pointerId]) return;
      state.pointers[e.pointerId] = { x: e.clientX, y: e.clientY };

      if (Object.keys(state.pointers).length === 2) {
        const pts = Object.values(state.pointers);
        const distance = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        state.scale = state.pinchStartScale * (distance / state.pinchStartDistance);
        applyScale();
      } else if (state.dragging && state.dragPointerId === e.pointerId) {
        content.scrollLeft = state.dragStartScrollLeft - (e.clientX - state.dragStartX);
        content.scrollTop = state.dragStartScrollTop - (e.clientY - state.dragStartY);
        e.preventDefault();
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      delete state.pointers[e.pointerId];
      if (state.dragPointerId === e.pointerId) {
        state.dragPointerId = null;
        state.dragging = false;
      }
      image.style.cursor = state.scale > 1 ? 'grab' : 'zoom-in';
    };

    image.addEventListener('pointerdown', handlePointerDown);
    image.addEventListener('pointermove', handlePointerMove);
    image.addEventListener('pointerup', handlePointerUp);
    image.addEventListener('pointercancel', handlePointerUp);

    (modal as any)._pluginImgurZoomState = state;
    (modal as any)._pluginImgurResetZoom = () => {
      state.scale = 1;
      state.lastScale = 1;
      applyScale();
    };
  }

  private buildCaptionWrapper(mediaNode: HTMLElement): HTMLElement {
    const wrapper = document.createElement('span');
    wrapper.className = 'plugin-imgur-media-wrapper' + (this.options.inline ? ' plugin-imgur-media-wrapper--inline' : '');
    wrapper.setAttribute('data-plugin-imgur-has-caption', '1');
    wrapper.appendChild(mediaNode);

    const caption = document.createElement('span');
    caption.className = 'plugin-imgur-caption';
    caption.textContent = this.options.caption || '';
    wrapper.appendChild(caption);
    return wrapper;
  }

  private showError(): void {
    const slot = this.container.querySelector('[data-plugin-imgur-media-slot]');
    if (slot) slot.textContent = 'imgurメディアの読み込みに失敗しました。';
    this.container.setAttribute('data-plugin-imgur-lazy-state', 'error');
    this.removeSpinner();
  }

  private removeSpinner(): void {
    this.container.querySelector('.plugin-imgur-loading-icon')?.remove();
    this.container.removeAttribute('data-plugin-imgur-lazy-container');
  }

  private static observer: IntersectionObserver | null = null;

  public static initAll(): void {
    const queue = (window as any).pluginImgurQueue || [];
    const containers = document.querySelectorAll('[data-plugin-imgur-lazy-container="true"]');

    if (!('IntersectionObserver' in window)) {
      containers.forEach(container => {
        const id = container.getAttribute('id');
        if (id) {
          const opts = queue.find((o: any) => o.containerId === id);
          if (opts && !this.instances.has(id)) {
            this.instances.set(id, new ImgurPlugin(opts));
          }
        }
      });
      return;
    }

    if (!this.observer) {
      this.observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting || entry.intersectionRatio > 0) {
            const container = entry.target as HTMLElement;
            const id = container.getAttribute('id');
            if (id) {
              const opts = queue.find((o: any) => o.containerId === id);
              if (opts && !this.instances.has(id)) {
                this.instances.set(id, new ImgurPlugin(opts));
                this.observer!.unobserve(container);
              }
            }
          }
        });
      }, { rootMargin: '0px 0px 256px 0px' });
    }

    containers.forEach(c => this.observer!.observe(c));
  }

  public static setupGlobalEvents(): void {
    document.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const openTrigger = target.closest('[data-plugin-imgur-open]');
      if (openTrigger) {
        e.preventDefault();
        const modalId = openTrigger.getAttribute('data-plugin-imgur-open');
        if (modalId) this.openModal(modalId, openTrigger.id);
        return;
      }

      const closeTrigger = target.closest('[data-plugin-imgur-close]');
      if (closeTrigger) {
        e.preventDefault();
        const modalId = closeTrigger.getAttribute('data-plugin-imgur-close');
        if (modalId) this.closeModal(modalId);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const activeModal = document.querySelector('.plugin-imgur-modal[data-plugin-imgur-active="true"]');
        if (activeModal) this.closeModal(activeModal.id);
      }
    });
  }

  public static portalModals(): void {
    document.querySelectorAll<HTMLElement>('.plugin-imgur-modal').forEach(modal => {
      if (modal.parentElement !== document.body) document.body.appendChild(modal);
    });
  }

  private static openModal(modalId: string, triggerId: string): void {
    const modal = document.getElementById(modalId);
    if (!modal) return;

    if (modal.parentElement !== document.body) document.body.appendChild(modal);

    // Ensure zoom is initialized (handles both static and dynamic markup)
    this.ensureZoomInitialized(modal);

    modal.classList.add('is-active');
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');
    modal.setAttribute('data-plugin-imgur-active', 'true');
    (modal as any)._pluginImgurTriggerId = triggerId;

    // Lock body scroll
    document.body.style.overflow = 'hidden';

    if ((modal as any)._pluginImgurResetZoom) {
      (modal as any)._pluginImgurResetZoom();
    }

    modal.querySelector<HTMLElement>('[data-plugin-imgur-focus]')?.focus();
  }

  private static closeModal(modalId: string): void {
    const modal = document.getElementById(modalId);
    if (!modal) return;

    modal.classList.remove('is-active');
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
    modal.removeAttribute('data-plugin-imgur-active');

    // Unlock body scroll
    document.body.style.overflow = '';

    let t = (modal as any)._pluginImgurTriggerId;
    if (t) {
      document.getElementById(t)?.focus();
    }
  }
}

// Global Initialization
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    ImgurPlugin.portalModals();
    ImgurPlugin.initAll();
    ImgurPlugin.setupGlobalEvents();
  });
} else {
  ImgurPlugin.portalModals();
  ImgurPlugin.initAll();
  ImgurPlugin.setupGlobalEvents();
}

window.pluginImgurInit = () => {
  ImgurPlugin.initAll();
};
function closest(el: HTMLElement, sel: string) { return el.closest(sel); } // For legacy compatibility if needed
