export const LAYOUT_FORMAT='terrarush-procedural-layout-v1';
export function validateLayout(d,types=null){
  if(!d||d.format!==LAYOUT_FORMAT||d.cellSize!==5||d.levelHeight!==5)throw new Error('Not a supported TerraRush layout file.');
  if(!['summer','winter','desert'].includes(d.env)||!Array.isArray(d.blocks)||!d.blocks.length||d.blocks.length>50000)throw new Error('Invalid environment or block count.');
  if(d.groundHeight!==undefined&&(!Number.isFinite(d.groundHeight)||d.groundHeight>0||d.groundHeight< -100000))throw new Error('Invalid grass ground height.');
  for(const [i,b] of d.blocks.entries()){
    if(!b||typeof b.t!=='string'||!b.t.startsWith('tr:')||b.t.length===3||(types&&!Object.hasOwn(types,b.t.slice(3))))throw new Error('Invalid block type at index: '+i);
    if(![b.x,b.y,b.z,b.r,b.axis,b.color].every(Number.isSafeInteger)||b.r<0||b.r>3||b.axis<0||b.axis>5||b.y<0||[b.x,b.y,b.z].some(n=>Math.abs(n)>100000))throw new Error('Invalid position or orientation at index: '+i);
    if(![0,1,2,3,32,33,34,35,36,37,38,39,40].includes(b.color))throw new Error('Invalid color at index: '+i);
    for(const key of ['checkpointOrder','startOrder'])if(b[key]!==undefined&&(!Number.isSafeInteger(b[key])||b[key]<0))throw new Error('Invalid checkpoint or start order at index: '+i);
    if(b.deck!==undefined&&(typeof b.deck!=='boolean'||!/^tr:(?:Plane)?(?:Start|Checkpoint|Finish)(?:Wide)?$/.test(b.t)))throw new Error('Only gate parts may specify a boolean deck at index: '+i);
    if(b.spawnDirection!==undefined&&(![-1,1].includes(b.spawnDirection)||!/^tr:(?:Plane)?Start(?:Wide)?$/.test(b.t)))throw new Error('Only start gates may specify spawnDirection -1 or 1 at index: '+i);
    if(b.smooth!==undefined&&(typeof b.smooth!=='boolean'||!/^tr:(?:IntersectionYLong(?:Left)?|TurnS(?:Long)?(?:Left|Right))$/.test(b.t)))throw new Error('Only Y junctions and S bends may specify smooth at index: '+i);
    if(b.roundEnds!==undefined&&(!['start','end','both'].includes(b.roundEnds)||!/^tr:(?:Straight(?:Short|Wide|PillarShort)?|Slope(?:Up|Down)?(?:Long)?|Turn(?:Short|Sharp|Long[23]?)|Checkpoint)$/.test(b.t)))throw new Error('Only level straights, level turns, ramps and checkpoints may specify roundEnds start/end/both at index: '+i);
    if(b.widths!==undefined&&(!Array.isArray(b.widths)||b.widths.length!==2||!b.widths.every(w=>Number.isFinite(w)&&w>=10&&w<=30)||!/^tr:(?:Straight(?:Short)?|Checkpoint)$/.test(b.t)))throw new Error('Only straight roads and checkpoints may specify two widths between 10 and 30 metres at index: '+i);
    if(b.rails!==undefined&&(!['both','left','right','none'].includes(b.rails)||!/^tr:Straight/.test(b.t)))throw new Error('Only straight roads may specify rails both/left/right/none at index: '+i);
  }
  return d;
}

// Preserve unknown JSON metadata, source attribution, duplicate anchors and order.
export function parseLayout(input,types){
  const document=typeof input==='string'?JSON.parse(input):JSON.parse(JSON.stringify(input));
  return validateLayout(document,types);
}

export function serializeLayout(document,types){
  return JSON.stringify(parseLayout(document,types),null,2);
}
