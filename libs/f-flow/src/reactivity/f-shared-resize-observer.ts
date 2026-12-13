import { Injectable, OnDestroy } from '@angular/core';

type FResizeListener = () => void;

/**
 * One ResizeObserver shared by every observed host instead of an observer per
 * node: N per-node observers delivered N separate callbacks in the first frame
 * after bootstrap (plus N observer allocations), while a single observer
 * reports all resized elements in one batched callback per frame.
 */
@Injectable()
export class FSharedResizeObserver implements OnDestroy {
  private _observer: ResizeObserver | null = null;
  private readonly _listeners = new Map<Element, Set<FResizeListener>>();

  /** Starts observing; returns a disposer that detaches this listener. */
  public observe(element: HTMLElement | SVGElement, listener: FResizeListener): () => void {
    let listeners = this._listeners.get(element);
    if (!listeners) {
      listeners = new Set();
      this._listeners.set(element, listeners);
      this._ensureObserver().observe(element);
    }
    listeners.add(listener);

    return () => this._unobserve(element, listener);
  }

  private _unobserve(element: Element, listener: FResizeListener): void {
    const listeners = this._listeners.get(element);
    if (!listeners?.delete(listener) || listeners.size) {
      return;
    }

    this._listeners.delete(element);
    this._observer?.unobserve(element);
    if (!this._listeners.size) {
      this._observer?.disconnect();
      this._observer = null;
    }
  }

  private _ensureObserver(): ResizeObserver {
    return (this._observer ??= new ResizeObserver((entries) => {
      for (const entry of entries) {
        const listeners = this._listeners.get(entry.target);
        if (!listeners) {
          continue;
        }
        // copy: a listener may unobserve (e.g. destroy its node) mid-iteration
        for (const listener of [...listeners]) {
          listener();
        }
      }
    }));
  }

  public ngOnDestroy(): void {
    this._observer?.disconnect();
    this._observer = null;
    this._listeners.clear();
  }
}
