/** ggwave ships a single CommonJS file (WASM inlined) without type declarations. */
declare module 'ggwave' {
  const factory: () => Promise<unknown>;
  export default factory;
}
