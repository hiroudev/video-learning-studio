import {makeProject} from '@revideo/core';
import './theme.css';
import {C, manifest} from './common';
import * as p1 from './scenes';
import * as p2 from './scenes2';
import * as p3 from './scenes3';
import * as p4 from './scenes4';
import * as p5 from './scenes5';

const T: Record<string, (sc: any) => any> = {...p1, ...p2, ...p3, ...p4, ...p5} as any;
export default makeProject({
  scenes: manifest.scenes.map(sc => {
    if (!T[sc.pattern]) throw new Error(`unknown pattern ${sc.pattern} (${sc.id})`);
    return T[sc.pattern](sc);
  }),
  settings: {
    shared: {size: {x: manifest.video.width, y: manifest.video.height}, background: C.bg},
    rendering: {fps: manifest.video.fps},
    preview: {fps: manifest.video.fps},
  },
});
