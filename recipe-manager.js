(()=>{
"use strict";
const $=id=>document.getElementById(id);
const URL="https://tvaqcbzmzpyltbbelwbw.supabase.co";
const KEY="sb_publishable_yqrAl20jwQlW4J8furYn3Q_kjQFIFrr";
let db=null,user=null,profiles=[],recipes=[],active=null,busy=false;
const status=(s,bad=false)=>{const el=$("recipeStatus");el.textContent=s;el.className="message"+(bad?" warn":"")};
const sayName=p=>{
 const base=String(p.product_name||"").replace(/\s+\(\d+\.\d{3} BD\)$/,"");
 const rate=(Number(p.unit_price_fils||0)/1000).toFixed(3);
 return base+" ("+rate+" BD)";
};
function renderProfiles(){
 const products=[...profiles].sort((a,b)=>String(a.item_code).localeCompare(String(b.item_code))||Number(a.unit_price_fils)-Number(b.unit_price_fils));
 const issue=$("recipeIssue");issue.replaceChildren(new Option(products.length?"Choose input product":"No profiles available",""));
 for(const p of products)issue.add(new Option(sayName(p),p.id));
 const out=$("recipeOutputs");out.replaceChildren();
 for(const p of products){const label=document.createElement("label");label.className="recipe-output-option";
 const cb=document.createElement("input");cb.type="checkbox";cb.value=p.id;cb.name="recipeOutput";cb.dataset.itemCode=p.item_code;
 const span=document.createElement("span");const strong=document.createElement("strong");strong.textContent=sayName(p);
 const small=document.createElement("small");small.textContent=p.review_status+" · "+p.sample_count+" samples"+(p.archived_at?" · previous price":"");
 span.append(strong,small);label.append(cb,span);out.append(label)}
 if(!products.length)out.textContent="No profiles available. Sign in and create product profiles in Barcode Learning.";
 updateOutputOptions();
}
function updateOutputOptions(){
 const issueId=$("recipeIssue").value;
 const issue=profiles.find(p=>p.id===issueId);
 document.querySelectorAll('input[name="recipeOutput"]').forEach(cb=>{
   const same=!!issue&&cb.dataset.itemCode===String(issue.item_code);
   if(same)cb.checked=false;
   cb.disabled=same;
   cb.closest(".recipe-output-option")?.classList.toggle("is-unavailable",same);
 });
}
function renderRecipes(){
 const select=$("recipeSaved");select.replaceChildren(new Option("Select a product recipe",""));
 for(const r of recipes)select.add(new Option(r.name,r.id));
}
function getConfig(){
 if(!active)return null;
 const issue=profiles.find(p=>p.id===active.issue_profile_id);
 const outputs=(active.output_profile_ids||[]).map(id=>profiles.find(p=>p.id===id)).filter(Boolean);
 if(!issue||!outputs.length)return null;
 const profileRates=code=>[...new Set(profiles.filter(p=>String(p.item_code)===String(code)).map(p=>Number(p.unit_price_fils)).filter(n=>Number.isInteger(n)&&n>0))];
 return {id:active.id,name:active.name,issue:{code:String(issue.item_code),name:issue.product_name,rate:Number(issue.unit_price_fils)||0},
   outputs:outputs.map(p=>({code:String(p.item_code),name:p.product_name,rate:Number(p.unit_price_fils)||0})),
   rates:Object.fromEntries([issue,...outputs].map(p=>[String(p.item_code),profileRates(p.item_code)]))};
}
function publishConfig(){
 window.MeatRecipeManager={getConfig};
 window.dispatchEvent(new CustomEvent("meat-recipe-changed",{detail:getConfig()}));
}
function selectRecipe(r){
 active=r||null;publishConfig();$("recipeName").value=r?.name||"";$("recipeIssue").value=r?.issue_profile_id||"";
 const ids=new Set(r?.output_profile_ids||[]);
 document.querySelectorAll('input[name="recipeOutput"]').forEach(x=>x.checked=ids.has(x.value));
 updateOutputOptions();
 $("recipeSaved").value=r?.id||"";$("recipeDelete").hidden=!r;
 $("recipeSelectionHint").textContent=r?"Selected: "+r.name+" · Ready to create a production paper.":"No product recipe selected. Choose a saved recipe before scanning.";
 if(r){$("recipeEditorPanel").hidden=true;$("recipeSetupToggle").setAttribute("aria-expanded","false");}
 $("recipeSave").textContent=r?"Update recipe":"Save recipe";
}
async function loadProfiles(){
 const {data,error}=await db.from("barcode_learning_profiles").select("id,item_code,product_name,review_status,sample_count,archived_at,price_series_id,price_version,unit_price_fils").eq("owner_id",user.id).order("product_name");
 if(error)throw error;profiles=data||[];renderProfiles();publishConfig();
}
async function loadRecipes(){
 const {data,error}=await db.from("meat_production_recipes").select("id,name,issue_profile_id,output_profile_ids,notes,updated_at").order("updated_at",{ascending:false});
 if(error)throw error;recipes=data||[];renderRecipes();selectRecipe(null);
}
function selectedOutputs(){return [...document.querySelectorAll('input[name="recipeOutput"]:checked')].map(x=>x.value)}
function validate(){
 const name=$("recipeName").value.trim(),issue=$("recipeIssue").value,outputs=selectedOutputs();
 if(!name)throw Error("Enter a recipe name.");
 if(!issue)throw Error("Choose the Recipe Issue product.");
 if(!outputs.length)throw Error("Select at least one Recipe GRN output product.");
 const issueProfile=profiles.find(p=>p.id===issue);
 if(outputs.includes(issue)||outputs.some(id=>profiles.find(p=>p.id===id)?.item_code===issueProfile?.item_code))
   throw Error("A price variant of the Recipe Issue PLU cannot also be a GRN output.");
 return {name,issue_profile_id:issue,output_profile_ids:outputs,owner_id:user.id,updated_at:new Date().toISOString()};
}
async function save(){
 if(busy)return;busy=true;$("recipeSave").disabled=true;
 try{if(!user)throw Error("Sign in through Save Paper first.");
 const payload=validate();let result;
 if(active){result=await db.from("meat_production_recipes").update(payload).eq("id",active.id).select().single()}
 else{result=await db.from("meat_production_recipes").insert(payload).select().single()}
 if(result.error)throw result.error;
 await loadRecipes();selectRecipe(recipes.find(x=>x.id===result.data.id)||result.data);status("Recipe saved.");
 }catch(e){status(e.message||"Could not save recipe.",true)}
 finally{busy=false;$("recipeSave").disabled=!user}
}
async function remove(){
 if(!active||busy)return;if(!confirm("Delete recipe '"+active.name+"'?"))return;busy=true;
 try{const {error}=await db.from("meat_production_recipes").delete().eq("id",active.id);if(error)throw error;
 await loadRecipes();status("Recipe deleted.");
 }catch(e){status(e.message||"Could not delete recipe.",true)}finally{busy=false}
}
async function init(){
 if(!window.supabase?.createClient){status("Database connection unavailable.",true);return}
 db=window.supabase.createClient(URL,KEY);
 const {data,error}=await db.auth.getSession();if(error)throw error;user=data.session?.user||null;
 db.auth.onAuthStateChange(async(_event,session)=>{user=session?.user||null;await refresh()});
 await refresh();
}
async function refresh(){
 if(!db)return;
 if(!user){
   profiles=[];recipes=[];active=null;publishConfig();renderProfiles();renderRecipes();
   $("recipeSelectionHint").textContent="Sign in to load saved recipes and product profiles.";
   $("recipeSave").disabled=true;
   status("Sign in on Barcode Learning to load your product profiles and create recipes.");
   return;
 }
 try{
   status("Loading your product profiles…");
   await Promise.all([loadProfiles(),loadRecipes()]);
   $("recipeSave").disabled=!profiles.length;
   if(!profiles.length)status("No product profiles found for this account. Create them in Barcode Learning.");
   else status("Product profiles loaded. Select one input and one or more different outputs.");
 }
 catch(e){
   $("recipeIssue").replaceChildren(new Option("Could not load products",""));
   $("recipeOutputs").textContent="Could not load product profiles. "+(e.message||"Check your sign-in and connection.");
   $("recipeSave").disabled=true;
   status(e.message||"Could not load recipes or trained profiles.",true);
 }
}
$("recipeSaved").addEventListener("change",()=>selectRecipe(recipes.find(r=>r.id===$("recipeSaved").value)||null));
$("recipeSetupToggle").addEventListener("click",()=>{selectRecipe(null);$("recipeEditorPanel").hidden=false;$("recipeSetupToggle").setAttribute("aria-expanded","true");$("recipeName").focus()});
$("recipeSetupClose").addEventListener("click",()=>{$("recipeEditorPanel").hidden=true;$("recipeSetupToggle").setAttribute("aria-expanded","false")});
$("recipeIssue").addEventListener("change",updateOutputOptions);
$("recipeSave").addEventListener("click",save);$("recipeDelete").addEventListener("click",remove);
$("recipeName").addEventListener("input",()=>{if(active)$("recipeSave").textContent="Update recipe"});
init().catch(e=>status(e.message||"Recipe setup failed.",true));
})();