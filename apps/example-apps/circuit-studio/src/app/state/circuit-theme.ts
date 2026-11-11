import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';

/** `blueprint` is the dark theme and the default; `paper` is the light one. */
export type CircuitThemeValue = 'blueprint' | 'paper';

const STORAGE_KEY = 'foblex-circuit-studio-theme';

@Injectable({ providedIn: 'root' })
export class CircuitTheme {
  private readonly _document = inject(DOCUMENT);
  private readonly _current = signal<CircuitThemeValue>('blueprint');

  public readonly current = this._current.asReadonly();

  constructor() {
    const saved = this._document.defaultView?.localStorage.getItem(STORAGE_KEY);
    this.set(saved === 'paper' ? 'paper' : 'blueprint');
  }

  public toggle(): void {
    this.set(this._current() === 'blueprint' ? 'paper' : 'blueprint');
  }

  public set(theme: CircuitThemeValue): void {
    this._document.documentElement.toggleAttribute(
      'data-circuit-theme-dark',
      theme === 'blueprint',
    );
    this._current.set(theme);
    this._document.defaultView?.localStorage.setItem(STORAGE_KEY, theme);
  }
}
