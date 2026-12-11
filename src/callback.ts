const params = new URLSearchParams(location.search);
const code = params.get('code');
if (code) {
  sessionStorage.setItem('oauth_code', code);
  location.replace('/ipad-ide/');
}