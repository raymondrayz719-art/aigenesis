export const fail=(status,message,code)=>Object.assign(new Error(message),{status,code});
export function asyncRoute(handler){return (req,res,next)=>Promise.resolve(handler(req,res,next)).catch(next);}
export function jsonBody(schema){return (req,res,next)=>{const parsed=schema.safeParse(req.body);if(!parsed.success)return res.status(400).json({error:parsed.error.issues[0]?.message||'Invalid request.',code:'validation_error'});req.validated=parsed.data;next();};}
