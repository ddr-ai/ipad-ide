const a=new URLSearchParams(location.search),e=a.get("code");e&&(sessionStorage.setItem("oauth_code",e),location.replace("/ipad-ide/"));
