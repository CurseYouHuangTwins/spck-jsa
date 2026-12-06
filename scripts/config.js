const link = document.createElement('link');
link.rel = 'stylesheet';
link.type = 'text/css';
link.href = '../css/style.css';

document.head.appendChild(link);
document.head.innerHTML += '<link href="https://cdn.jsdelivr.net/npm/bootstrap@6.0.0-alpha.1/dist/css/bootstrap.min.css" rel="stylesheet" integrity="sha384-B/GM4XqrwHnWXNOWMbloTmrYXZg10cakYGmpfsR/bbzQ6JAJI4ihuyADKLnBgrCe" crossorigin="anonymous"><link rel="icon" type="image/x-icon" href="../favicon.ico">'
document.body.innerHTML = `<nav class="navbar md:navbar-expand bg-1">
  <div class="container-fluid">
    <a class="navbar-brand" href="index.html">TechnoInfo</a>
    <button class="btn-icon navbar-toggler" type="button" data-bs-toggle="drawer" data-bs-target="#navbarDrawer" aria-controls="navbarDrawer" aria-expanded="false" aria-label="Toggle navigation">
      <span class="navbar-toggler-icon" aria-hidden="true"></span>
    </button>
    <dialog class="drawer drawer-end" tabindex="-1" id="navbarDrawer" aria-labelledby="navbarDrawerLabel">
      <div class="drawer-header">
        <h5 class="drawer-title" id="navbarDrawerLabel">Menu</h5>
        <button type="button" class="btn-close" data-bs-dismiss="drawer" aria-label="Close"></button>
      </div>
      <div class="drawer-body mb-2 md:mb-0">
        <ul class="nav navbar-nav me-auto">
          <li class="nav-item">
            <a class="nav-link" href="index.html">Home</a>
          </li>
          <li class="nav-item">
            <a class="nav-link" href="search.html">Search</a>
          </li>
        </ul>
        <form class="hstack gap-2" role="search" action="search.html">
          <input class="form-control" type="text" placeholder="Search" aria-label="Search" >
          <button class="btn-outline theme-success" type="submit">Search</button>
        </form>
      </div>
    </dialog>
  </div>
</nav>` + document.body.innerHTML
document.body.innerHTML += '<div class="container"><footer class="py-3 my-4"><ul class="nav justify-content-center border-bottom pb-3 mb-3"><li class="nav-item"><a href="index.html" class="nav-link px-2 fg-2">Home</a></li><li class="nav-item"><a href="#" class="nav-link px-2 fg-2">Features</a></li><li class="nav-item"><a href="#" class="nav-link px-2 fg-2">Pricing</a></li><li class="nav-item"><a href="#" class="nav-link px-2 fg-2">FAQs</a></li><li class="nav-item"><a href="#" class="nav-link px-2 fg-2">About</a></li></ul><p class="text-center fg-2">Credits to Icecat for providing listing details</p></footer></div>'

const bootstrapScript = document.createElement('script');
bootstrapScript.type = 'module';
bootstrapScript.src = 'https://cdn.jsdelivr.net/npm/bootstrap@6.0.0-alpha.1/dist/js/bootstrap.bundle.min.js';
bootstrapScript.crossOrigin = 'anonymous';
document.body.appendChild(bootstrapScript);




export const ICECAT_PROXY_URL = "https://snowy-pine-57a7.hung027558.workers.dev/live"