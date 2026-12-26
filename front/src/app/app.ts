import { Component, signal } from '@angular/core';
@Component({
  selector: 'app-root',
  template: `<main>
    <h1>mon-app</h1>
    <p>Interface : <b>Angular</b></p>
    <p>Réponse de /api/hello : <b class="ok">{{ message() }}</b></p>
  </main>`,
  styles: `main{font-family:Segoe UI,sans-serif;max-width:640px;margin:60px auto;padding:32px;border:1px solid #d1d9e0;border-radius:12px;font-size:20px} h1{margin-top:0;color:#c3002f} .ok{color:#1a7f37}`,
})
export class App {
  message = signal('...');
  constructor() {
    fetch('/api/hello')
      .then((r) => r.json())
      .then((d) => this.message.set(d.message))
      .catch(() => this.message.set('API injoignable'));
  }
}
