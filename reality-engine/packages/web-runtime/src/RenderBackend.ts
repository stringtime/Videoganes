import { Engine, WebGPUEngine, type AbstractEngine } from './babylon.js';

export type BackendPreference = 'auto' | 'webgpu' | 'webgl2';
export type RenderBackendKind = 'webgpu' | 'webgl2';

export interface RenderBackendInfo {
  kind: RenderBackendKind;
  /** Why this backend was chosen (e.g. fallback reason). */
  reason: string;
  /** GPU description if the browser exposes it. */
  adapter: string;
}

export interface CreatedRenderEngine {
  engine: AbstractEngine;
  backend: RenderBackendInfo;
}

export class UnsupportedBrowserError extends Error {
  override readonly name = 'UnsupportedBrowserError';
}

export function isBackendPreference(value: unknown): value is BackendPreference {
  return value === 'auto' || value === 'webgpu' || value === 'webgl2';
}

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === 'string' ? error : 'unknown error';

/**
 * Create the render engine: WebGPU if available and requested, otherwise
 * WebGL 2. WebGL 1 is intentionally not supported (no float render targets,
 * no MSAA render targets, no instancing guarantees).
 */
export async function createRenderEngine(
  canvas: HTMLCanvasElement,
  preference: BackendPreference = 'auto',
): Promise<CreatedRenderEngine> {
  let fallbackReason = preference === 'webgl2' ? 'requested via configuration' : '';

  if (preference !== 'webgl2') {
    try {
      const supported = await WebGPUEngine.IsSupportedAsync;
      if (!supported) throw new Error('navigator.gpu is unavailable or no adapter was found');
      const engine = new WebGPUEngine(canvas, {
        antialias: true,
        stencil: true,
        adaptToDeviceRatio: false,
        powerPreference: 'high-performance',
        // GPU frame time for diagnostics; Babylon requests only features the adapter offers.
        deviceDescriptor: { requiredFeatures: ['timestamp-query'] },
      });
      await engine.initAsync();
      const info = engine.getInfo();
      return {
        engine,
        backend: {
          kind: 'webgpu',
          reason: preference === 'webgpu' ? 'requested via configuration' : 'best available',
          adapter: [info.vendor, info.renderer, info.version].filter((s) => !s.startsWith('unknown')).join(' ') || 'unknown',
        },
      };
    } catch (error) {
      fallbackReason = `WebGPU unavailable: ${describe(error)}`;
      if (preference === 'webgpu') {
        console.warn(`[reality] ${fallbackReason}; falling back to WebGL 2`);
      }
    }
  }

  let engine: Engine;
  try {
    engine = new Engine(
      canvas,
      true,
      { stencil: true, preserveDrawingBuffer: false, powerPreference: 'high-performance', disableWebGL2Support: false },
      false,
    );
  } catch (error) {
    throw new UnsupportedBrowserError(`WebGL could not be initialized: ${describe(error)}`);
  }
  if (engine.webGLVersion < 2) {
    engine.dispose();
    throw new UnsupportedBrowserError(
      'This browser/GPU only offers WebGL 1. REALITY ENGINE requires WebGPU or WebGL 2.',
    );
  }
  const gl = engine._gl as WebGL2RenderingContext;
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const adapter = debugInfo
    ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
    : String(gl.getParameter(gl.RENDERER));
  return { engine, backend: { kind: 'webgl2', reason: fallbackReason || 'best available', adapter } };
}

/** The part of a WebGPU device's error event that is reported. */
export interface GpuValidationError {
  message: string;
}

interface UncapturedErrorTarget {
  addEventListener(type: 'uncapturederror', listener: (event: { error: GpuValidationError }) => void): void;
  removeEventListener(type: 'uncapturederror', listener: (event: { error: GpuValidationError }) => void): void;
}

/**
 * Reports WebGPU errors that no error scope caught (invalid pipelines, invalid
 * command buffers, …). One such error usually means a whole frame was dropped:
 * WebGPU rejects the command buffer and nothing is presented, while WebGL 2
 * would still draw. Returns an unsubscribe function; a no-op on WebGL 2.
 */
export function watchGpuErrors(engine: AbstractEngine, listener: (error: GpuValidationError) => void): () => void {
  // Babylon keeps the GPUDevice private; it is the documented WebGPU event target.
  const device = (engine as unknown as { _device?: UncapturedErrorTarget })._device;
  if (!(engine instanceof WebGPUEngine) || !device) return () => {};
  const handler = (event: { error: GpuValidationError }): void => listener(event.error);
  device.addEventListener('uncapturederror', handler);
  return () => device.removeEventListener('uncapturederror', handler);
}
