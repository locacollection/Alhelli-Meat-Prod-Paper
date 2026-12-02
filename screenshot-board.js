(()=>{
"use strict";
const PROJECT_URL="https://tvaqcbzmzpyltbbelwbw.supabase.co",PUBLIC_KEY="sb_publishable_yqrAl20jwQlW4J8furYn3Q_kjQFIFrr";
const BUCKET="temporary-reference-screenshots",TABLE="reference_screenshots",MAX_BYTES=15*1024*1024,MAX_FILES=10;
const $=id=>document.getElementById(id),client=window.supabase.createClient(PROJECT_URL,PUBLIC_KEY);
let currentUser=null,busy=false,selectedFiles=[];
const say=(id,text,error=false)=>{const el=$(id);el.textContent=text||"";el.classList.toggle("is-error",!!error)};
const fmtDate=value=>new Date(value).toLocaleString([],{dateStyle:"medium",timeStyle:"short"});
const safeName=value=>String(value||"").replaceAll("/","_").replaceAll(String.fromCharCode(92),"_").replace(/[?%*:|"<>]/g,"_").slice(0,100);
const imageExtensions={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"};
function updateUploadButton(){$("screenshotUploadButton").disabled=!currentUser||!selectedFiles.length||busy}
function renderSelectedFiles(){
  const list=$("screenshotSelectedFiles");list.replaceChildren();
  $("screenshotFileName").textContent=selectedFiles.length?selectedFiles.length+" photo"+(selectedFiles.length===1?"":"s")+" selected":"Choose screenshots";
  selectedFiles.forEach((file,index)=>{
    const item=document.createElement("div");item.className="screenshot-selected-file";
    const name=document.createElement("span");name.textContent=file.name+" · "+(file.size/1024/1024).toFixed(1)+" MB";
    const remove=document.createElement("button");remove.type="button";remove.className="mini";remove.textContent="Remove";remove.setAttribute("aria-label","Remove "+file.name);
    remove.addEventListener("click",()=>{selectedFiles.splice(index,1);renderSelectedFiles();updateUploadButton()});
    item.append(name,remove);list.append(item);
  });
  updateUploadButton();
}
function setSignedIn(user){currentUser=user||null;$("screenshotAuthPanel").hidden=!!user;$("screenshotUploadForm").hidden=!user;$("screenshotGalleryPanel").hidden=!user;if(user){$("screenshotSignedInAs").textContent=user.email||"Signed in";void loadScreenshots()}else{$("screenshotGallery").replaceChildren();$("screenshotGalleryInfo").textContent="Sign in to view your temporary references."}updateUploadButton()}
async function cleanupExpired(){
  const now=new Date().toISOString(),{data,error}=await client.from(TABLE).select("id,storage_path").lt("expires_at",now);
  if(error)throw error;if(!data?.length)return 0;
  const {error:storageError}=await client.storage.from(BUCKET).remove(data.map(x=>x.storage_path));if(storageError)throw storageError;
  const {error:delError}=await client.from(TABLE).delete().in("id",data.map(x=>x.id));if(delError)throw delError;return data.length;
}
async function loadScreenshots(){
  if(!currentUser)return;$("screenshotGallery").replaceChildren();$("screenshotGalleryInfo").textContent="Loading your temporary references…";say("screenshotGalleryStatus","");
  try{
    const removed=await cleanupExpired();
    const {data,error}=await client.from(TABLE).select("id,group_id,title,notes,storage_path,created_at,expires_at").eq("user_id",currentUser.id).gt("expires_at",new Date().toISOString()).order("created_at",{ascending:false}).limit(500);
    if(error)throw error;
    const groups=new Map();
    for(const row of data||[]){
      const key=row.group_id||row.id;
      if(!groups.has(key))groups.set(key,{group_id:key,title:row.title,notes:row.notes,created_at:row.created_at,expires_at:row.expires_at,images:[]});
      groups.get(key).images.push(row);
    }
    const records=[...groups.values()],photoCount=(data||[]).length;
    $("screenshotGalleryInfo").textContent=records.length+" entr"+(records.length===1?"y":"ies")+" · "+photoCount+" photo"+(photoCount===1?"":"s")+" · each entry expires after 7 days";
    if(removed)say("screenshotGalleryStatus",removed+" expired photo"+(removed===1?" was":"s were")+" cleaned up.");
    if(!records.length){const empty=document.createElement("div");empty.className="screenshot-empty";empty.textContent="No screenshot entries yet. Upload one or more photos above to start a reference thread.";$("screenshotGallery").append(empty);return}
    for(const record of records)await renderCard(record);
  }catch(error){$("screenshotGalleryInfo").textContent="Could not load the screenshot board.";say("screenshotGalleryStatus",error.message||String(error),true)}
}
async function renderCard(record){
  const card=document.createElement("article");card.className="screenshot-card";
  const images=document.createElement("div");images.className="screenshot-card-images";
  for(const photo of record.images){
    const {data,error}=await client.storage.from(BUCKET).createSignedUrl(photo.storage_path,3600);
    if(error){say("screenshotGalleryStatus","A screenshot preview could not be loaded: "+error.message,true);continue}
    const image=document.createElement("img");image.className="screenshot-card-image";image.src=data.signedUrl;image.alt=record.title||"Uploaded screenshot";image.loading="lazy";
    image.addEventListener("click",()=>openPreview(record,data.signedUrl));images.append(image);
  }
  const body=document.createElement("div");body.className="screenshot-card-body";
  const title=document.createElement("h3");title.textContent=record.title||"Screenshot entry";
  const notes=document.createElement("p");notes.textContent=record.notes||"No notes added.";
  const meta=document.createElement("div");meta.className="screenshot-card-meta";meta.textContent=record.images.length+" photo"+(record.images.length===1?"":"s")+" · uploaded "+fmtDate(record.created_at)+" · expires "+fmtDate(record.expires_at);
  const actions=document.createElement("div");actions.className="screenshot-card-actions";
  const share=document.createElement("button");share.type="button";share.className="mini";share.textContent="Copy links for ChatGPT";share.addEventListener("click",()=>void copyShareLinks(record,share));
  const remove=document.createElement("button");remove.type="button";remove.className="mini is-danger";remove.textContent="Delete entry";remove.addEventListener("click",()=>void deleteScreenshotEntry(record,remove));
  actions.append(share,remove);body.append(title,notes,meta,actions);card.append(images,body);$("screenshotGallery").append(card);
}
function openPreview(record,url){$("screenshotPreviewTitle").textContent=record.title||"Screenshot entry";$("screenshotPreviewNotes").textContent=record.notes||"";$("screenshotPreviewImage").src=url;const dialog=$("screenshotPreviewDialog");if(typeof dialog.showModal==="function")dialog.showModal();else dialog.setAttribute("open","")}
async function copyShareLinks(record,button){
  button.disabled=true;button.textContent="Preparing links…";
  try{
    const links=[];
    for(let i=0;i<record.images.length;i++){
      const {data,error}=await client.storage.from(BUCKET).createSignedUrl(record.images[i].storage_path,86400);
      if(error)throw error;links.push("Photo "+(i+1)+": "+data.signedUrl);
    }
    const message="Screenshot reference: "+(record.title||"Screenshot entry")+(record.notes?"\nWhat to inspect: "+record.notes:"")+"\n"+links.join("\n")+"\nLinks are private and valid for 24 hours.";
    if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(message);button.textContent="Links copied";say("screenshotGalleryStatus","Copied "+links.length+" private photo links, valid for 24 hours. Paste the full message into your ChatGPT conversation.")}
    else{window.prompt("Copy the complete screenshot reference and all photo links:",message);button.textContent="Copy links for ChatGPT"}
  }catch(error){button.textContent="Copy links for ChatGPT";say("screenshotGalleryStatus",error.message||String(error),true)}
  finally{button.disabled=false;setTimeout(()=>{if(button.isConnected)button.textContent="Copy links for ChatGPT"},2200)}
}
async function deleteScreenshotEntry(record,button){
  if(!window.confirm("Delete this entry and all "+record.images.length+" attached photo"+(record.images.length===1?"":"s")+"?"))return;
  button.disabled=true;
  try{
    const paths=record.images.map(photo=>photo.storage_path),ids=record.images.map(photo=>photo.id);
    const {error:storageError}=await client.storage.from(BUCKET).remove(paths);if(storageError)throw storageError;
    const {error}=await client.from(TABLE).delete().in("id",ids).eq("user_id",currentUser.id);if(error)throw error;
    await loadScreenshots();say("screenshotGalleryStatus","Screenshot entry and all attached photos deleted.");
  }catch(error){button.disabled=false;say("screenshotGalleryStatus","Could not delete screenshot entry: "+(error.message||error),true)}
}
$("screenshotFile").addEventListener("change",()=>{
  const incoming=Array.from($("screenshotFile").files||[]);$("screenshotFile").value="";
  if(selectedFiles.length+incoming.length>MAX_FILES){say("screenshotUploadStatus","You can attach up to "+MAX_FILES+" photos to one entry.",true);return}
  for(const file of incoming){
    if(!imageExtensions[file.type]){say("screenshotUploadStatus",file.name+" is not a supported image. Choose JPG, PNG, WEBP or GIF.",true);return}
    if(file.size>MAX_BYTES){say("screenshotUploadStatus",file.name+" is larger than 15 MB.",true);return}
    if(!selectedFiles.some(existing=>existing.name===file.name&&existing.size===file.size&&existing.lastModified===file.lastModified))selectedFiles.push(file);
  }
  renderSelectedFiles();say("screenshotUploadStatus",selectedFiles.length+" photo"+(selectedFiles.length===1?"":"s")+" ready to upload.");
});
$("screenshotUploadForm").addEventListener("submit",async event=>{
  event.preventDefault();if(!currentUser||busy)return;
  if(!selectedFiles.length)return say("screenshotUploadStatus","Choose at least one image first.",true);
  busy=true;updateUploadButton();$("screenshotUploadButton").textContent="Uploading…";say("screenshotUploadStatus","Uploading "+selectedFiles.length+" photos securely…");
  const groupId=crypto.randomUUID(),title=$("screenshotTitle").value.trim()||safeName(selectedFiles[0].name.replace(/\.[^.]+$/,"")),notes=$("screenshotNotes").value.trim(),uploadedPaths=[];
  try{
    for(const file of selectedFiles){
      const extension=imageExtensions[file.type],path=currentUser.id+"/"+crypto.randomUUID()+"."+extension;
      const {error}=await client.storage.from(BUCKET).upload(path,file,{cacheControl:"3600",upsert:false,contentType:file.type});
      if(error)throw error;uploadedPaths.push(path);
    }
    const expiresAt=new Date(Date.now()+7*24*60*60*1000).toISOString();
    const rows=uploadedPaths.map(path=>({user_id:currentUser.id,group_id:groupId,title,notes,storage_path:path,expires_at:expiresAt}));
    const {error:insertError}=await client.from(TABLE).insert(rows);
    if(insertError)throw insertError;
    $("screenshotUploadForm").reset();selectedFiles=[];renderSelectedFiles();
    say("screenshotUploadStatus","Entry uploaded with "+uploadedPaths.length+" photo"+(uploadedPaths.length===1?"":"s")+". You can copy all its links from the entry below.");
    await loadScreenshots();
  }catch(error){
    if(uploadedPaths.length)await client.storage.from(BUCKET).remove(uploadedPaths);
    say("screenshotUploadStatus","Upload failed: "+(error.message||error),true);
  }finally{busy=false;$("screenshotUploadButton").textContent="Upload screenshots";updateUploadButton()}
});
$("screenshotLoginForm").addEventListener("submit",async event=>{event.preventDefault();const button=$("screenshotLoginButton");button.disabled=true;say("screenshotLoginStatus","Signing in…");const {data,error}=await client.auth.signInWithPassword({email:$("screenshotEmail").value.trim(),password:$("screenshotPassword").value});$("screenshotPassword").value="";button.disabled=false;if(error)return say("screenshotLoginStatus",error.message,true);say("screenshotLoginStatus","Signed in.");setSignedIn(data.user)});
$("screenshotSignOut").addEventListener("click",async()=>{const {error}=await client.auth.signOut();if(error)return say("screenshotGalleryStatus",error.message,true);setSignedIn(null)});
$("screenshotPreviewClose").addEventListener("click",()=> $("screenshotPreviewDialog").close());
$("screenshotPreviewDialog").addEventListener("click",event=>{if(event.target===$("screenshotPreviewDialog"))$("screenshotPreviewDialog").close()});
client.auth.getSession().then(({data,error})=>{if(error)say("screenshotLoginStatus",error.message,true);setSignedIn(data.session?.user||null)});
client.auth.onAuthStateChange((_event,session)=>setSignedIn(session?.user||null));
})();