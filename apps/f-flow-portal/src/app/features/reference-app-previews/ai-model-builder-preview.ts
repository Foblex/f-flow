import { ChangeDetectionStrategy, Component } from '@angular/core';
import { useEmbeddedReferenceAppUrl } from './embedded-reference-app-url';

@Component({
  selector: 'ai-model-builder',
  standalone: true,
  template: `
    <iframe
      class="reference-app-frame"
      [src]="safeUrl"
      [attr.title]="title"
      loading="lazy"
      referrerpolicy="strict-origin-when-cross-origin"
      allow="fullscreen"
      allowfullscreen
    ></iframe>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: 100%;
    }

    .reference-app-frame {
      display: block;
      width: 100%;
      height: 100%;
      border: 0;
      background: transparent;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiModelBuilderPreview {
  protected readonly title = 'AI Model Builder';
  protected readonly safeUrl = useEmbeddedReferenceAppUrl('ai-model-builder', 4307).safeUrl;
}
