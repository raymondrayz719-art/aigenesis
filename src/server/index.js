import http from 'node:http';
import { openDatabase } from './db.js';
import { createApp } from './app.js';
import { startTradingWorker } from './trading.js';
import { startMarketWorker } from './market.js';
import { seedAdminAccount } from './auth.js';

const db=openDatabase();
seedAdminAccount(db);
const app=createApp({db,serveClient:process.env.NODE_ENV==='production'});
const server=http.createServer(app);
const port=Number(process.env.PORT||(process.env.NODE_ENV==='production'?3000:3001));
server.listen(port,'0.0.0.0',()=>console.info(`AI Genesis Pro API listening on ${port}; internal trading mode is simulation only.`));
const stopWorker=process.env.WORKER_ENABLED==='false'?()=>{}:startTradingWorker(db);
const stopMarket=startMarketWorker();

function shutdown(){stopWorker();stopMarket();server.close(()=>{db.close();process.exit(0);});setTimeout(()=>process.exit(1),10000).unref();}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
