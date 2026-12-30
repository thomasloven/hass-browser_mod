/** Deliver HA's legacy hass snapshots to a custom card while its popup is open. */
export class PopupCardHass {
  private _card: any;
  private _hass: any;
  private _custom = false;
  private _open = false;
  private _connected = false;
  private _active = false;
  private _states: any;
  private _unsubscribe?: () => void;
  private _subscription = 0;

  constructor(private readonly _host: HTMLElement) {}

  setCard(card: any, custom: boolean): void {
    this._stop();
    this._card = card;
    this._custom = custom;
    this._forward();
    this._start();
  }

  setHass(hass: any): void {
    this._hass = hass;
    this._forward();
  }

  setOpen(open: boolean): void {
    this._open = open;
    if (open) this._start();
    else this._stop();
  }

  connected(): void {
    this._connected = true;
    this._start();
  }

  disconnected(): void {
    this._connected = false;
    this._stop();
  }

  private _start(): void {
    if (!this._connected || !this._open || !this._card || !this._custom || this._active) return;
    this._active = true;
    const subscription = ++this._subscription;
    const event: any = new CustomEvent("context-request", { bubbles: true, composed: true });
    event.context = "states";
    event.subscribe = true;
    event.callback = (states, unsubscribe) => {
      if (subscription !== this._subscription || !this._connected || !this._open) {
        unsubscribe?.();
        return;
      }
      if (this._unsubscribe && this._unsubscribe !== unsubscribe) this._unsubscribe();
      this._unsubscribe = unsubscribe;
      if (states && states !== this._states) {
        this._states = states;
        try {
          this._forward();
        } catch (error) {
          // Do not prevent other context consumers from receiving this update.
          queueMicrotask(() => { throw error; });
        }
      }
    };
    this._host.dispatchEvent(event);
  }

  private _stop(): void {
    this._active = false;
    this._subscription++;
    this._unsubscribe?.();
    this._unsubscribe = undefined;
    this._states = undefined;
  }

  private _forward(): void {
    if (!this._card || !this._hass) return;
    if (!this._custom) {
      this._card.hass = this._hass;
      return;
    }
    this._card.hass = Object.defineProperties({}, {
      ...Object.getOwnPropertyDescriptors(this._hass),
      states: {
        value: this._states ?? this._hass.states,
        enumerable: true,
        writable: true,
        configurable: true,
      },
    });
  }
}
