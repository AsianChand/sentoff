import{d as R,f as U,k as W,m as E,n as H}from"./c-GAIJH7LT.js";import{a as T}from"./c-NKRJGQUC.js";import"./c-D7GV5NLM.js";import{h as _}from"./c-DEZTYDSZ.js";import{d as o}from"./c-PXOLDTER.js";import"./c-43ZPNXN5.js";import{b as I}from"./c-FWNMOCUV.js";import{i as N}from"./c-I7D3EFR7.js";import"./c-RH4SG3Y4.js";import"./c-QHO3IC4O.js";import"./c-3RWNX7T6.js";import"./c-QYNBCXQH.js";import"./c-5ANCHJNK.js";import"./c-U7O7VFPF.js";import"./c-AGECPKSN.js";import"./c-RSGKGPE4.js";import"./c-7PRO4QCZ.js";import{a as S,b as n}from"./c-5NMESVFD.js";import"./c-AB4YGWQZ.js";import"./c-5TT7WCJH.js";import"./c-SCEKJ6E5.js";import"./c-ZZCJJQMC.js";import"./c-3I5TK5OO.js";import{j as P}from"./c-ENWVGY26.js";import"./c-6P75ZRUL.js";import{Hb as C,Ja as x,Jb as k,Sa as A}from"./c-NLE63AGD.js";import{a as Y,b as q}from"./c-ELHS7OEO.js";import"./c-FKNR4ZMH.js";import"./c-6PQBVLMM.js";import"./c-VPKCHZND.js";import"./c-CXCRTIW4.js";import"./c-Y5IDS73N.js";import"./c-EOJHSOVG.js";import"./c-ZGKGPQLM.js";import"./c-K7K5IFKF.js";import"./c-YGPDNZMD.js";import{e as b}from"./c-7SW4JVF5.js";var e=b(q(),1);var a=b(Y(),1);var ne={component:()=>{let[s,m]=(0,a.useState)(!0),{authenticated:p,user:O}=k(),{walletProxy:u,closePrivyModal:y,createAnalyticsEvent:v,client:V}=x(),{navigate:$,data:j,onUserCloseViaDialogOrKeybindRef:F}=C(),[l,z]=(0,a.useState)(void 0),[f,d]=(0,a.useState)(""),[c,w]=(0,a.useState)(!1),{entropyId:h,entropyIdVerifier:B,onCompleteNavigateTo:g,onSuccess:D,onFailure:K}=j.recoverWallet,i=(r="User exited before their wallet could be recovered")=>{y({shouldCallAuthOnSuccess:!1}),K(typeof r=="string"?new P(r):r)};return F.current=i,(0,a.useEffect)((()=>{if(!p)return i("User must be authenticated and have a Privy wallet before it can be recovered")}),[p]),(0,e.jsxs)(o,{children:[(0,e.jsx)(o.Header,{icon:T,title:"Enter your password",subtitle:"Please provision your account on this new device. To continue, enter your recovery password.",showClose:!0,onClose:i}),(0,e.jsx)(o.Body,{children:(0,e.jsx)(G,{children:(0,e.jsxs)("div",{children:[(0,e.jsxs)(U,{children:[(0,e.jsx)(R,{type:s?"password":"text",onChange:r=>(t=>{t&&z(t)})(r.target.value),disabled:c,style:{paddingRight:"2.3rem"}}),(0,e.jsx)(W,{style:{right:"0.75rem"},children:s?(0,e.jsx)(E,{onClick:()=>m(!1)}):(0,e.jsx)(H,{onClick:()=>m(!0)})})]}),!!f&&(0,e.jsx)(J,{children:f})]})})}),(0,e.jsxs)(o.Footer,{children:[(0,e.jsx)(o.HelpText,{children:(0,e.jsxs)(_,{children:[(0,e.jsx)("h4",{children:"Why is this necessary?"}),(0,e.jsx)("p",{children:"You previously set a password for this wallet. This helps ensure only you can access it"})]})}),(0,e.jsx)(o.Actions,{children:(0,e.jsx)(L,{loading:c||!u,disabled:!l,onClick:async()=>{w(!0);let r=await V.getAccessToken(),t=A(O,h);if(!r||!t||l===null)return i("User must be authenticated and have a Privy wallet before it can be recovered");try{v({eventName:"embedded_wallet_recovery_started",payload:{walletAddress:t.address}}),await u?.recover({accessToken:r,entropyId:h,entropyIdVerifier:B,recoveryPassword:l}),d(""),g?$(g):y({shouldCallAuthOnSuccess:!1}),D?.(t),v({eventName:"embedded_wallet_recovery_completed",payload:{walletAddress:t.address}})}catch(M){N(M)?d("Invalid recovery password, please try again."):d("An error has occurred, please try again.")}finally{w(!1)}},$hideAnimations:!h&&c,children:"Recover your account"})}),(0,e.jsx)(o.Watermark,{})]})]})}},G=n.div`
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
`,J=n.div`
  line-height: 20px;
  height: 20px;
  font-size: 13px;
  color: var(--privy-color-error);
  text-align: left;
  margin-top: 0.5rem;
`,L=n(I)`
  ${({$hideAnimations:s})=>s&&S`
      && {
        /* Remove animations because the recoverWallet task on the iframe partially
           blocks the renderer, so the animation stutters and doesn't look good */
        transition: none;
      }
    `}
`;export{ne as PasswordRecoveryScreen,ne as default};
