import{a as z,b as q}from"./c-DDUXLS4O.js";import{a as k}from"./c-5HUPSAYJ.js";import{g as j}from"./c-DEZTYDSZ.js";import{a as F}from"./c-BYC6XOLB.js";import{M as P}from"./c-M4SOINMA.js";import"./c-PXOLDTER.js";import"./c-43ZPNXN5.js";import"./c-FWNMOCUV.js";import{b as d}from"./c-5NMESVFD.js";import{A as x,B as E}from"./c-5TT7WCJH.js";import"./c-SCEKJ6E5.js";import"./c-ZZCJJQMC.js";import"./c-3I5TK5OO.js";import"./c-ENWVGY26.js";import"./c-6P75ZRUL.js";import{Hb as O,Ja as N,Jb as I,Q as L,T as A,V as f,Za as U,vb as M}from"./c-NLE63AGD.js";import{a as B,b as X}from"./c-ELHS7OEO.js";import"./c-FKNR4ZMH.js";import{b as v}from"./c-6PQBVLMM.js";import"./c-VPKCHZND.js";import"./c-CXCRTIW4.js";import"./c-Y5IDS73N.js";import"./c-EOJHSOVG.js";import"./c-ZGKGPQLM.js";import{S as D,y as R}from"./c-K7K5IFKF.js";import"./c-YGPDNZMD.js";import{e as _}from"./c-7SW4JVF5.js";var t=_(X(),1);var a=_(B(),1);var Y=d.img`
  && {
    height: ${e=>e.size==="sm"?"65px":"140px"};
    width: ${e=>e.size==="sm"?"65px":"140px"};
    border-radius: 16px;
    margin-bottom: 12px;
  }
`,Z=e=>{if(!R(e))return e;try{let i=D(e);return i.includes("\uFFFD")?e:i}catch{return e}},ee=e=>{try{let i=v.decode(e),o=new TextDecoder().decode(i);return o.includes("\uFFFD")?e:o}catch{return e}},te=e=>{let{types:i,primaryType:o,...l}=e.typedData;return(0,t.jsxs)(t.Fragment,{children:[(0,t.jsx)(ae,{data:l}),(0,t.jsx)(k,{text:(n=e.typedData,JSON.stringify(n,null,2)),itemName:"full payload to clipboard"})," "]});var n},re=({method:e,messageData:i,copy:o,iconUrl:l,isLoading:n,success:p,walletProxyIsLoading:g,errorMessage:u,isCancellable:h,onSign:c,onCancel:C,onClose:m})=>(0,t.jsx)(F,{title:o.title,subtitle:o.description,showClose:!0,onClose:m,icon:P,iconVariant:"subtle",helpText:u?(0,t.jsx)(oe,{children:u}):void 0,primaryCta:{label:o.buttonText,onClick:c,disabled:n||p||g,loading:n},secondaryCta:h?{label:"Not now",onClick:C,disabled:n||p||g}:void 0,watermark:!0,children:(0,t.jsxs)(j,{children:[l?(0,t.jsx)(Y,{style:{alignSelf:"center"},size:"sm",src:l,alt:"app image"}):null,(0,t.jsxs)(ie,{children:[e==="personal_sign"&&(0,t.jsx)(V,{children:Z(i)}),e==="eth_signTypedData_v4"&&(0,t.jsx)(te,{typedData:i}),e==="solana_signMessage"&&(0,t.jsx)(V,{children:ee(i)})]})]})}),Ee={component:()=>{let{authenticated:e}=I(),{initializeWalletProxy:i,closePrivyModal:o}=N(),{navigate:l,data:n,onUserCloseViaDialogOrKeybindRef:p}=O(),[g,u]=(0,a.useState)(!0),[h,c]=(0,a.useState)(""),[C,m]=(0,a.useState)(),[S,b]=(0,a.useState)(null),[J,T]=(0,a.useState)(!1);(0,a.useEffect)((()=>{e||l("LandingScreen")}),[e]),(0,a.useEffect)((()=>{i(M).then((r=>{u(!1),r||(c("An error has occurred, please try again."),m(new E(new x(h,f.E32603_DEFAULT_INTERNAL_ERROR.eipCode))))}))}),[]);let{method:W,data:$,confirmAndSign:G,onSuccess:H,onFailure:K,uiOptions:s}=n.signMessage,Q={title:s?.title||"Sign message",description:s?.description||"Signing this message will not cost you any fees.",buttonText:s?.buttonText||"Sign and continue"},y=r=>{r?H(r):K(C||new E(new x("The user rejected the request.",f.E4001_USER_REJECTED_REQUEST.eipCode))),o({shouldCallAuthOnSuccess:!1}),setTimeout((()=>{b(null),c(""),m(void 0)}),200)};return p.current=()=>{y(S)},(0,t.jsx)(re,{method:W,messageData:$,copy:Q,iconUrl:s?.iconUrl&&typeof s.iconUrl=="string"?s.iconUrl:void 0,isLoading:J,success:S!==null,walletProxyIsLoading:g,errorMessage:h,isCancellable:s?.isCancellable,onSign:async()=>{T(!0),c("");try{let r=await G();b(r),T(!1),setTimeout((()=>{y(r)}),U)}catch(r){console.error(r);let w=r instanceof A&&r.code===L.MISSING_MFA_ENROLLMENT?r.message:"An error has occurred, please try again.";c(w),m(new E(new x(w,f.E32603_DEFAULT_INTERNAL_ERROR.eipCode))),T(!1)}},onCancel:()=>y(null),onClose:()=>y(S)})}},ie=d.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 16px;
`,oe=d.p`
  && {
    margin: 0;
    width: 100%;
    text-align: center;
    color: var(--privy-color-error-dark);
    font-size: 14px;
    line-height: 22px;
  }
`,ae=d(q)`
  margin-top: 0;
`,V=d(z)`
  margin-top: 0;
`;export{Ee as SignRequestScreen,re as SignRequestView,Ee as default};
