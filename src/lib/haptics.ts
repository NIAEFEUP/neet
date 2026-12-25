/**
 * Tiny web-haptics helper.
 *
 * Android/Chromium: `navigator.vibrate` gives real haptic ticks.
 * Desktop: silent no-op.
 *
 * iOS Safari has no Vibration API. Since iOS 18, a native
 * `<input type="checkbox" switch>` plays the system switch tick when a real
 * finger toggles it. WebKit closed script-triggered toggles in iOS 26.5, so
 * every iOS path here is driven by an actual touch:
 *
 * - Tap surfaces get a transparent `<label>` wired to a hidden switch. A real
 *   tap forwards a trusted click to the switch and keeps scroll gestures alive,
 *   because the switch itself never sits under the finger.
 * - Drag surfaces get a transparent switch under the finger. Once the switch
 *   has been held and tracked by WebKit, moving its other half under the same
 *   finger makes WebKit report another toggle, which gives a tick per step.
 *   The catch is that a switch swallows the touch it receives, so a drag that
 *   starts on that surface does not scroll the page.
 */
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const TICK_INTERVAL_MS = 32;
const IOS_DRAG_GRACE_MS = 225;
/**
 * The switch is wider than the surface so the finger can be placed on either
 * side of its midpoint while the visible clip stays small. The minimum keeps
 * WebKit's start-position special case out of play on tiny ranges.
 */
const IOS_SWITCH_MIN_WIDTH = 240;
const IOS_LEFT_SIDE_FRACTION = 0.2;
const IOS_RIGHT_SIDE_FRACTION = 0.8;

type SwitchInput = HTMLInputElement & { switch?: boolean };

type ActiveDrag = {
	trigger: () => void;
};

let lastTickAt = 0;
let activeIosDrag: ActiveDrag | null = null;
let iosSupport: boolean | undefined;

function isIos() {
	if (typeof navigator === "undefined") return false;
	return (
		/iPad|iPhone|iPod/.test(navigator.userAgent) ||
		(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
	);
}

function createSwitchInput(): SwitchInput {
	const input = document.createElement("input");
	input.type = "checkbox";
	input.setAttribute("switch", "");
	// Keep the hidden switch click from reaching the control underneath.
	input.addEventListener("click", (event) => event.stopPropagation());
	return input as SwitchInput;
}

function supportsIosSwitchHaptics() {
	if (iosSupport !== undefined) return iosSupport;
	if (typeof document === "undefined" || !isIos()) {
		iosSupport = false;
		return iosSupport;
	}

	const input = createSwitchInput();
	iosSupport = "switch" in input && input.switch === true;
	return iosSupport;
}

function prefersReducedMotion() {
	return (
		typeof window !== "undefined" &&
		window.matchMedia(REDUCED_MOTION_QUERY).matches
	);
}

function vibrate(pattern: number | number[]) {
	if (typeof window === "undefined" || typeof navigator === "undefined") return;
	if (typeof navigator.vibrate !== "function") return;
	if (prefersReducedMotion()) return;

	try {
		navigator.vibrate(pattern);
	} catch {
		// A browser can reject vibration when the page has no activation.
	}
}

function ensurePositioned(node: HTMLElement) {
	if (getComputedStyle(node).position !== "static") return () => {};
	const previous = node.style.position;
	node.style.position = "relative";
	return () => {
		node.style.position = previous;
	};
}

/** A short tap for grabbing the control or pressing Reset. */
export function hapticTap() {
	vibrate(14);
}

/** A light detent tick when a drag crosses a whole step. */
export function hapticTick() {
	const now = performance.now();
	if (now - lastTickAt < TICK_INTERVAL_MS) return;

	lastTickAt = now;

	if (activeIosDrag) {
		activeIosDrag.trigger();
		return;
	}

	vibrate(10);
}

type TapOverlayOptions = {
	/** Put the label underneath the host's own children. */
	prepend?: boolean;
	/** Runs on a real click of the overlay, before the switch's own default action. */
	onTap?: (event: MouseEvent) => void;
};

function mountTapOverlay(node: HTMLElement, options: TapOverlayOptions) {
	if (!supportsIosSwitchHaptics() || typeof window === "undefined") return;

	const media = window.matchMedia(REDUCED_MOTION_QUERY);
	let dispose: (() => void) | undefined;

	function createOverlay() {
		const restorePosition = ensurePositioned(node);
		const controller = new AbortController();
		const { signal } = controller;
		const label = document.createElement("label");
		label.setAttribute("aria-hidden", "true");
		label.dataset.hapticOverlay = "";
		Object.assign(label.style, {
			position: "absolute",
			inset: "0",
			display: "block",
			touchAction: "manipulation",
			cursor: "inherit",
			borderRadius: getComputedStyle(node).borderRadius,
		});
		label.style.setProperty("-webkit-tap-highlight-color", "transparent");

		const input = createSwitchInput();
		Object.assign(input.style, {
			position: "absolute",
			width: "1px",
			height: "1px",
			margin: "0",
			visibility: "hidden",
		});
		label.append(input);

		if (options.onTap) {
			const onTap = options.onTap;
			let pressStarted = false;
			// Let a tap reach the callback and the switch, but keep scroll gestures
			// and the host's own pointer handlers out of the overlay's way.
			label.addEventListener(
				"pointerdown",
				(event) => {
					event.stopPropagation();
					pressStarted = true;
					try {
						// Keep the click on the label even when the finger drifts off it,
						// otherwise WebKit retargets the click to the common ancestor.
						label.setPointerCapture(event.pointerId);
					} catch {
						// Capture is best-effort; the fallback below still runs the tap.
					}
				},
				{ signal },
			);
			label.addEventListener(
				"click",
				(event) => {
					event.stopPropagation();
					pressStarted = false;
					onTap(event);
				},
				{ signal },
			);
			label.addEventListener(
				"pointercancel",
				() => {
					pressStarted = false;
				},
				{ signal },
			);
			node.addEventListener(
				"click",
				(event) => {
					if (!pressStarted) return;
					pressStarted = false;
					if (event.target !== node) return;
					event.stopPropagation();
					onTap(event);
				},
				{ signal },
			);
		}

		if (options.prepend) node.prepend(label);
		else node.append(label);

		return () => {
			controller.abort();
			label.remove();
			restorePosition();
		};
	}

	function applyPreference() {
		if (media.matches) {
			dispose?.();
			dispose = undefined;
		} else if (!dispose) {
			dispose = createOverlay();
		}
	}

	applyPreference();
	media.addEventListener("change", applyPreference);

	return () => {
		media.removeEventListener("change", applyPreference);
		dispose?.();
	};
}

/** Add a native iOS tap tick to a tappable element (a button, for example). */
export function hapticTapTarget(node: HTMLElement) {
	return mountTapOverlay(node, {});
}

/** Tap tick for a surface whose existing pointer handler must not swallow the tap. */
export function hapticTapBackdrop(onTap: (event: MouseEvent) => void) {
	return (node: HTMLElement) => mountTapOverlay(node, { prepend: true, onTap });
}

function createDragSurface(node: HTMLElement) {
	const restorePosition = ensurePositioned(node);
	const clip = document.createElement("div");
	clip.setAttribute("aria-hidden", "true");
	clip.dataset.hapticDrag = "";
	Object.assign(clip.style, {
		position: "absolute",
		// Match the picker's extended grab area, not just the painted pill.
		inset: "-4px -12px",
		zIndex: "20",
		overflow: "clip",
		pointerEvents: "none",
		opacity: "0.01",
	});

	const input = createSwitchInput();
	input.tabIndex = -1;
	Object.assign(input.style, {
		position: "absolute",
		top: "0",
		height: "100%",
		margin: "0",
		direction: "ltr",
		pointerEvents: "auto",
		touchAction: "pan-y",
	});
	clip.append(input);
	node.append(clip);

	let gesture: AbortController | null = null;
	let startedAt = 0;
	let sideRight = false;
	let pendingFlip: number | undefined;
	let frame = 0;
	/** Latest finger x, so each flip can put the opposite half right under it. */
	let lastTouchX: number | null = null;

	function placeSide(right: boolean, touchX: number | null) {
		const rect = clip.getBoundingClientRect();
		const width = Math.max(rect.width * 4, IOS_SWITCH_MIN_WIDTH);
		const local = touchX === null ? rect.width / 2 : touchX - rect.left;
		const fraction = right ? IOS_RIGHT_SIDE_FRACTION : IOS_LEFT_SIDE_FRACTION;

		sideRight = right;
		input.style.width = `${width}px`;
		input.style.left = `${local - width * fraction}px`;
	}

	function resetIdle() {
		lastTouchX = null;
		input.removeAttribute("switch");
		// Start every gesture from the same resting state, so WebKit's pointer
		// tracking threshold never inherits the previous drag's checked state.
		input.checked = false;
		input.setAttribute("switch", "");
		placeSide(false, null);
	}

	function clearActive() {
		if (activeIosDrag === surface) activeIosDrag = null;
	}

	function flip() {
		pendingFlip = undefined;
		if (!gesture) return;

		// Move the opposite half of the native switch under the same finger.
		placeSide(!sideRight, lastTouchX);
		input.getBoundingClientRect();
	}

	function cancelGesture() {
		gesture?.abort();
		gesture = null;
		if (pendingFlip !== undefined) {
			window.clearTimeout(pendingFlip);
			pendingFlip = undefined;
		}
		clearActive();
	}

	function interrupt() {
		cancelGesture();
		resetIdle();
	}

	const surface: ActiveDrag = {
		trigger() {
			if (!gesture || pendingFlip !== undefined) return;

			// WebKit starts tracking a switch drag after roughly 200ms. Requests
			// before then merge into one flip at the end of that window.
			const wait = IOS_DRAG_GRACE_MS - (performance.now() - startedAt);
			if (wait > 0) pendingFlip = window.setTimeout(flip, wait);
			else flip();
		},
	};

	function onTouchStart(event: TouchEvent) {
		const touch = event.touches[0];
		if (!event.isTrusted || event.touches.length !== 1 || !touch) return;

		cancelGesture();
		cancelAnimationFrame(frame);
		resetIdle();
		lastTouchX = touch.clientX;
		placeSide(false, lastTouchX);
		startedAt = performance.now();
		gesture = new AbortController();
		activeIosDrag = surface;

		const options = {
			signal: gesture.signal,
			capture: true,
			passive: true,
		};
		document.addEventListener("touchstart", interrupt, options);
		document.addEventListener("visibilitychange", interrupt, options);
		window.addEventListener("blur", interrupt, options);
	}

	function onTouchMove(event: TouchEvent) {
		const touch = event.touches[0];
		if (touch) lastTouchX = touch.clientX;
	}

	function onTouchEnd(event: TouchEvent) {
		if (!gesture) return;

		if (event.type === "touchcancel" || event.touches.length > 0) {
			if (event.cancelable) event.preventDefault();
			input.removeAttribute("switch");
		}

		cancelGesture();
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(resetIdle);
	}

	const controller = new AbortController();
	input.addEventListener("touchstart", onTouchStart, {
		passive: true,
		signal: controller.signal,
	});
	input.addEventListener("touchmove", onTouchMove, {
		passive: true,
		signal: controller.signal,
	});
	input.addEventListener("touchend", onTouchEnd, {
		passive: false,
		signal: controller.signal,
	});
	input.addEventListener("touchcancel", onTouchEnd, {
		passive: false,
		signal: controller.signal,
	});
	resetIdle();

	return () => {
		controller.abort();
		cancelGesture();
		cancelAnimationFrame(frame);
		clip.remove();
		restorePosition();
	};
}

/** Add native iOS drag ticks to a surface that already handles its own pointer drag. */
export function hapticDragSurface(node: HTMLElement) {
	if (!supportsIosSwitchHaptics() || typeof window === "undefined") return;

	const media = window.matchMedia(REDUCED_MOTION_QUERY);
	let destroy: (() => void) | undefined;

	function applyPreference() {
		if (media.matches) {
			destroy?.();
			destroy = undefined;
		} else if (!destroy) {
			destroy = createDragSurface(node);
		}
	}

	applyPreference();
	media.addEventListener("change", applyPreference);

	return () => {
		media.removeEventListener("change", applyPreference);
		destroy?.();
	};
}
