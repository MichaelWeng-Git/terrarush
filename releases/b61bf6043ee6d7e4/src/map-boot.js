import {authorizeGame} from './game-access.js';
if(await authorizeGame())await import('./map-view.js');
