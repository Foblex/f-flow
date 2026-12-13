import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ModelStudio } from './components/model-studio/model-studio';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [ModelStudio],
  template: '<model-studio />',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {}
