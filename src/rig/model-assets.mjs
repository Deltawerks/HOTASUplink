// The packager and desktop process also use this list, without loading the 3D renderer.
export const defaultRigId = 'vkb-gladiator-evo-omni';
export const virpilAlphaId = 'virpil-constellation-alpha';
export const t16000mDuoId = 't16000m-duo';
export const x56Id = 'x56-rhino';
export const solRDuoId = 'sol-r-duo';
const solR = new URL('../../assets/rig/sol-r.glb', import.meta.url).href;
export const modelAssetsByRig = {
  [defaultRigId]: {
    left: new URL('../../assets/rig/left.glb', import.meta.url).href,
    right: new URL('../../assets/rig/right.glb', import.meta.url).href,
    sem: new URL('../../assets/rig/sem.glb', import.meta.url).href,
  },
  [virpilAlphaId]: {
    left: new URL('../../assets/rig/virpil-alpha-prime-left.glb', import.meta.url).href,
    right: new URL('../../assets/rig/virpil-alpha-prime-right.glb', import.meta.url).href,
    pedals: new URL('../../assets/rig/virpil-r1-falcon-pedals.glb', import.meta.url).href,
  },
  [t16000mDuoId]: {
    apache: new URL('../../assets/rig/apache-button-box.glb', import.meta.url).href,
    left: new URL('../../assets/rig/t16000m-fcs-left.glb', import.meta.url).href,
    right: new URL('../../assets/rig/t16000m-fcs-right.glb', import.meta.url).href,
  },
  [x56Id]: {
    left: new URL('../../assets/rig/x56-throttle.glb', import.meta.url).href,
    right: new URL('../../assets/rig/x56-stick.glb', import.meta.url).href,
  },
  [solRDuoId]: {
    left: solR, right: solR,
    pedals: new URL('../../assets/rig/logitech-pro-rudder.glb', import.meta.url).href,
  },
};
