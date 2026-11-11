import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CircuitStudio } from './components/circuit-studio/circuit-studio';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CircuitStudio],
  template: '<circuit-studio />',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {}
