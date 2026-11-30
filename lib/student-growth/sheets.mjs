import {SCHEMA} from './schema.mjs';
const utf8 = new TextEncoder();
const b64url = value => btoa(String.fromCharCode(...new Uint8Array(value))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const json64 = value => b64url(utf8.encode(JSON.stringify(value)));
export async function sha256(value) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export class SheetsStore {
  constructor(env, transport = fetch) { this.env=env;this.transport=transport;this.access=null; }
  async token() {
    if(this.access && this.access.until>Date.now()+60000)return this.access.token;
    const service=JSON.parse(this.env.GOOGLE_SERVICE_ACCOUNT_JSON);
    const now=Math.floor(Date.now()/1000);
    const head=json64({alg:'RS256',typ:'JWT'});
    const body=json64({iss:service.client_email,scope:'https://www.googleapis.com/auth/spreadsheets',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600});
    const pem=service.private_key.replace(/-----[^-]+-----|\s/g,'');
    const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
    const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,utf8.encode(`${head}.${body}`));
    const response=await this.transport('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:`${head}.${body}.${b64url(sig)}`}),signal:AbortSignal.timeout(15000)});
    const result=await response.json();
    if(!response.ok||!result.access_token)throw new Error('GOOGLE_AUTH');
    this.access={token:result.access_token,until:Date.now()+Number(result.expires_in)*1000};return this.access.token;
  }
  async call(path,options={}) {
    const response=await this.transport(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(this.env.SHEET_ID)}/${path}`,{...options,headers:{Authorization:`Bearer ${await this.token()}`,'Content-Type':'application/json'},signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error('SHEETS_UNAVAILABLE');return response.json();
  }
  async rows(tab) {
    const columns=SCHEMA[tab];if(!columns)throw new Error('INVALID_TABLE');
    const end=String.fromCharCode(64+columns.length);
    // Read the populated column range, including history beyond the first 10,000 rows.
    const data=await this.call(`values/${encodeURIComponent(`${tab}!A1:${end}`)}`);
    const [headers,...rows]=data.values||[];
    if(JSON.stringify(headers)!==JSON.stringify(columns))throw new Error('SCHEMA_MISMATCH');
    return rows.map(row=>Object.fromEntries(columns.map((key,i)=>[key,row[i]??'']))).filter(row=>row.id);
  }
  async append(tab,records) {
    const values=records.map(record=>SCHEMA[tab].map(key=>record[key]??''));
    await this.call(`values/${encodeURIComponent(`${tab}!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,{method:'POST',body:JSON.stringify({majorDimension:'ROWS',values})});
  }
}
export const latest = rows => [...new Map(rows.map(row=>[row.id,row])).values()];
