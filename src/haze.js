// Mgła dla całej gry. Podmienia fragmenty shaderów three.js, więc trzeba to wczytać przed pierwszym rysowaniem.
// Ląd, drzewa i postacie giną w kolorze VIEW.landHaze, a woda w kolorze nieba. Dlatego kontynent za granicą rysowania
// zostaje na horyzoncie jako jednolita sylwetka i przy zbliżaniu płynnie nabiera szczegółów.
import * as THREE from 'three';
import { VIEW } from './config.js';

const { ShaderChunk } = THREE;
const tint = (hex) => Object.values(new THREE.Color(hex).getRGB({}, THREE.SRGBColorSpace)).map((v) => v.toFixed(4)).join(', '), land = tint(VIEW.landHaze), snow = tint(VIEW.snowHaze);

// Prawdziwa odległość od kamery liczona dla każdego piksela: nie zmienia się przy obracaniu głowy i jest dokładna na wielkich trójkątach.
ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogView;\n#endif';
ShaderChunk.fog_vertex = '#ifdef USE_FOG\nvFogView = mvPosition.xyz;\n#endif';
ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear, fogFar;
  varying vec3 vFogView;
#endif`;
// three.js nakłada mgłę na końcu, na gotowe kolory sRGB, dlatego landHaze też jest w sRGB.
ShaderChunk.fog_fragment = `#ifdef USE_FOG
  float fogDepth = length(vFogView);
  float fogFactor = smoothstep(fogNear, fogFar, fogDepth);
  vec3 fogTint = fogColor;
  #ifndef OPEN_SEA
    vec3 landTint = vec3(${land});
    #ifdef USE_COLOR // śnieg poznajemy po jasnym, niebieskawym kolorze ścianki
      landTint = mix(landTint, vec3(${snow}), smoothstep(0.42, 0.55, vColor.b));
    #endif
    fogTint = mix(landTint, fogColor, 0.75 * smoothstep(0.0, ${VIEW.hazeDepth.toFixed(1)}, fogDepth - fogFar));
  #endif
  #ifdef FAR_MOUNTAINS // bledsze niż ląd, żeby sylwetka kontynentu odcinała się od nich
    fogTint = mix(fogTint, fogColor, 0.65);
    fogFactor *= ${VIEW.mountainHaze.toFixed(2)};
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogTint, fogFactor);
#endif`;
