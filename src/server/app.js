import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import rateLimit from 'express-rate-limit';
import { createAuth } from './auth.js';
import { createApiRouter } from './routes.js';

const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');

export function createApp({db,logger=console,serveClient=true}){
  const app=express();app.disable('x-powered-by');app.set('trust proxy',1);
  app.use(express.json({limit:'32kb'}));
  app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');next();});
  app.get('/_app/health',(req,res)=>res.status(200).json({ok:true,service:'ai-genesis-pro'}));
  app.get('/api/health',(req,res)=>res.status(200).json({ok:true,mode:'simulation',durableStorage:false}));
  const auth=createAuth(db);
  app.use('/api',rateLimit({windowMs:60_000,limit:180,standardHeaders:true,legacyHeaders:false,skip:(req)=>req.path==='/health'}));
  app.use('/api/auth/login',rateLimit({windowMs:60_000,limit:12,standardHeaders:true,legacyHeaders:false}));
  app.use('/api',createApiRouter({db,auth,logger}));
  if(serveClient){const clientDir=path.join(projectRoot,'dist/client');app.use(express.static(clientDir,{index:false,fallthrough:true}));app.get(/.*/, (req,res,next)=>{if(req.path.startsWith('/api/')||req.path==='/events'||req.path.startsWith('/manus-')||req.path==='/_app/health')return next();res.sendFile(path.join(clientDir,'index.html'),(err)=>err&&next(err));});}
  app.use((err,req,res,next)=>{logger.error?.({err,path:req.path},'request_error');const status=Number(err.status)||500;res.status(status).json({error:status>=500?'The request could not be completed.':err.message,code:err.code||'request_error'});});
  return app;
}
