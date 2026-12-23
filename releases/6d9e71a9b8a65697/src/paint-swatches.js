// Garage paint chips and the course picker share one rounded outline.
export const hex='M50 7.36 A14 14 0 0 1 57 9.24 L87 26.56 A14 14 0 0 1 94 38.68 V73.32 A14 14 0 0 1 87 85.44 L57 102.76 A14 14 0 0 1 43 102.76 L13 85.44 A14 14 0 0 1 6 73.32 V38.68 A14 14 0 0 1 13 26.56 L43 9.24 A14 14 0 0 1 50 7.36 Z';

// The unlock thresholds use the same integer millimetres as tr_distance_leaderboard.
export const paints=[
 {id:'pearl',name:'Pearl White',color:'#e6ecea',km:0},
 {id:'graphite',name:'Graphite',color:'#343944',km:0},
 {id:'corsa',name:'Racing Red',color:'#ee3443',km:0},
 {id:'onyx',name:'Onyx',color:'#141720',km:0},
 {id:'ivory',name:'Ivory',color:'#f1dfc2',km:0},
 {id:'claret',name:'Claret',color:'#821e3d',km:0},
 {id:'racing-green',name:'Racing Green',color:'#075648',km:0},
 {id:'midnight',name:'Midnight',color:'#142e58',km:0},
 {id:'champagne',name:'Champagne',color:'#cbaa7f',km:0},
 {id:'blue',name:'Apex Blue',color:'#3174ff',km:0},
 {id:'mint',name:'Glacier Mint',color:'#70ebcd',km:5},
 {id:'orange',name:'Tangerine',color:'#ff8737',km:20},
 {id:'silver',name:'Silver',color:'#c8d5e2',km:30},
 {id:'violet',name:'Ultraviolet',color:'#a379ff',km:50},
 {id:'gold',name:'Gold',color:'#edb954',km:75},
 {id:'yellow',name:'Solar Yellow',color:'#ffcf3d',km:100},
 {id:'copper',name:'Copper',color:'#ba6846',km:125},
 // Iridescent pigments shift towards a second hue at grazing angles.
 {id:'garnet',name:'Garnet',color:'#580e22',edge:'#f86155',km:150},
 {id:'jade',name:'Imperial Jade',color:'#013d37',edge:'#50dcad',km:200},
 {id:'sapphire',name:'Sapphire',color:'#0d215d',edge:'#568fff',km:250},
 {id:'rose-gold',name:'Rose Gold',color:'#ad6763',edge:'#ffe2af',km:300},
 {id:'amethyst',name:'Amethyst',color:'#331752',edge:'#d976dc',km:375},
 {id:'aurora',name:'Aurora',color:'#0a8587',edge:'#9045e7',km:450},
 {id:'moonstone',name:'Moonstone',color:'#91a5be',edge:'#ffe9ce',km:550},
 {id:'eclipse',name:'Eclipse',color:'#1f1441',edge:'#ff733e',km:650},
 {id:'opal',name:'Opal',color:'#d4f5ed',edge:'#c584ed',km:800},
 {id:'black-gold',name:'Black Gold',color:'#101115',edge:'#e9b554',km:1000}
];
