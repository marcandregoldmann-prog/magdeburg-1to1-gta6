export interface InputActionCallbacks {
  onInteract?: () => void;
  onCameraCycle?: () => void;
  onWeaponCycle?: () => void;
  onLightsToggle?: () => void;
  onSirenToggle?: () => void;
  onReload?: () => void;
  onToggleMap?: () => void;
  onSelectWeaponIndex?: (idx: number) => void;
}

export class InputManager {
  // Normalized movement (-1..1) from either keyboard or touch joystick
  moveX = 0;
  moveY = 0;
  sprint = false;
  jump = false;

  // Vehicle touch/keyboard state
  throttle = 0; // 0..1
  brake = 0; // 0..1
  steer = 0; // -1 (right) .. +1 (left)
  handbrake = false;

  // Combat & camera
  fire = false;
  aim = false;
  lookDeltaX = 0;
  lookDeltaY = 0;

  private keys = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchThrottle = 0;
  private touchBrake = 0;
  private touchSteer = 0;
  private touchHandbrake = false;
  private touchFire = false;
  private touchAim = false;
  private touchJump = false;

  private callbacks: InputActionCallbacks = {};
  private mouseFire = false;
  private mouseAim = false;
  private draggingLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private canvasEl: HTMLElement | null = null;

  constructor(callbacks: InputActionCallbacks = {}) {
    this.callbacks = callbacks;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  attachCanvas(el: HTMLElement): void {
    this.canvasEl = el;
    el.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    el.addEventListener('contextmenu', this.handleContextMenu);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    if (this.canvasEl) {
      this.canvasEl.removeEventListener('mousedown', this.handleMouseDown);
      this.canvasEl.removeEventListener('contextmenu', this.handleContextMenu);
    }
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.mouseFire = false;
    this.mouseAim = false;
    this.draggingLook = false;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }
    const code = e.code;
    const wasDown = this.keys.has(code);
    this.keys.add(code);

    if (!wasDown) {
      if (code === 'KeyF' || code === 'KeyE') this.callbacks.onInteract?.();
      else if (code === 'KeyC') this.callbacks.onCameraCycle?.();
      else if (code === 'KeyQ') this.callbacks.onWeaponCycle?.();
      else if (code === 'KeyL') this.callbacks.onLightsToggle?.();
      else if (code === 'KeyH') this.callbacks.onSirenToggle?.();
      else if (code === 'KeyR') this.callbacks.onReload?.();
      else if (code === 'KeyM') this.callbacks.onToggleMap?.();
      else if (code === 'Digit1') this.callbacks.onSelectWeaponIndex?.(0);
      else if (code === 'Digit2') this.callbacks.onSelectWeaponIndex?.(1);
      else if (code === 'Digit3') this.callbacks.onSelectWeaponIndex?.(2);
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseFire = true;
      this.draggingLook = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else if (e.button === 2) {
      this.mouseAim = true;
      this.draggingLook = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (document.pointerLockElement === this.canvasEl) {
      this.lookDeltaX += e.movementX;
      this.lookDeltaY += e.movementY;
      return;
    }
    if (this.draggingLook) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.lookDeltaX += dx;
      this.lookDeltaY += dy;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseFire = false;
    if (e.button === 2) this.mouseAim = false;
    if (!this.mouseFire && !this.mouseAim) {
      this.draggingLook = false;
    }
  };

  // --- Touch Overlay Bindings ---
  setTouchMove(x: number, y: number): void {
    this.touchMoveX = Math.max(-1, Math.min(1, x));
    this.touchMoveY = Math.max(-1, Math.min(1, y));
  }

  addTouchLookDelta(dx: number, dy: number): void {
    this.lookDeltaX += dx * 1.45;
    this.lookDeltaY += dy * 1.2;
  }

  setTouchFire(active: boolean): void {
    this.touchFire = active;
  }

  setTouchAim(active: boolean): void {
    this.touchAim = active;
  }

  setTouchJump(active: boolean): void {
    this.touchJump = active;
  }

  setTouchVehicle(throttle: number, brake: number, steer: number, handbrake: boolean): void {
    this.touchThrottle = Math.max(0, Math.min(1, throttle));
    this.touchBrake = Math.max(0, Math.min(1, brake));
    this.touchSteer = Math.max(-1, Math.min(1, steer));
    this.touchHandbrake = handbrake;
  }

  consumeLookDelta(): { dx: number; dy: number } {
    const dx = this.lookDeltaX;
    const dy = this.lookDeltaY;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    return { dx, dy };
  }

  update(): void {
    let kx = 0;
    let ky = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) kx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) kx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ky += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ky -= 1;

    this.moveX = Math.abs(this.touchMoveX) > 0.05 ? this.touchMoveX : kx;
    this.moveY = Math.abs(this.touchMoveY) > 0.05 ? this.touchMoveY : ky;

    const mag = Math.hypot(this.moveX, this.moveY);
    if (mag > 1) {
      this.moveX /= mag;
      this.moveY /= mag;
    }

    this.sprint =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      Math.hypot(this.touchMoveX, this.touchMoveY) > 0.72;

    this.jump = this.keys.has('Space') || this.touchJump;

    // Vehicle inputs (steer: +1 left, -1 right for Rapier vehicle)
    const kThrottle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const kBrake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const kSteerLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const kSteerRight = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const kSteer = kSteerLeft - kSteerRight;

    this.throttle = Math.max(kThrottle, this.touchThrottle);
    this.brake = Math.max(kBrake, this.touchBrake);
    this.steer = Math.abs(this.touchSteer) > 0.04 ? this.touchSteer : kSteer;
    this.handbrake = this.keys.has('Space') || this.touchHandbrake;

    this.fire = this.mouseFire || this.touchFire;
    this.aim = this.mouseAim || this.touchAim;
  }
}
