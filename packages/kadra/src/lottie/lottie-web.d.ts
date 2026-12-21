// The SVG player of lottie-web as an ES module, so that Vite need not convert it.
declare module 'lottie-web/build/player/esm/lottie_svg.min.js' {
  import type { LottiePlayer } from 'lottie-web';

  const lottie: LottiePlayer;
  export default lottie;
}
