
const Debug_Prefix = "Animated Background DEBUG: ";
const Log_Prefix = "Animated Background: "

//globals
var Root;
var Hui;
var Header;
var Lovelace;
var Animated_Config;
var Haobj = null;
var View;
var Panel_Holder;
var Debug_Mode = false;
var Loaded = false;
var View_Loaded = false;
var Meme_Remover = null;
var Meme_Count = 0;
var Refresh_Timer = null;
var Opacity = 99;
var Restart_Timer = null;
var Media_Generation = 0;
var Active_Media = null;
var Active_Object_URL = null;
var Active_Canvas = null;
var Active_Frame = null;
var Active_Poster_Cleanup = null;
var Styled_Roots = new Set();
const Animated_Background_Version = "1.4.0";
const Video_Cache_Name = "animated-background-v1";
const Poster_Cache_Name = "animated-background-posters-v1";
const Video_Downloads = new Map();
const Video_Retry_After = new Map();
function startupPosterKey() {
  return "animated-background-startup-v1:" + (window.location ? window.location.pathname : "/");
}
var Startup_Poster_Url = null;
try { Startup_Poster_Url = window.localStorage.getItem(startupPosterKey() + ":selected"); } catch (error) {}
var Startup_Poster = readStartupPoster(Startup_Poster_Url);

function readStartupPoster(wantedUrl) {
  try {
    var entries = JSON.parse(window.localStorage.getItem(startupPosterKey()) || "[]");
    if (!Array.isArray(entries)) return null;
    entries = entries.filter(function(entry) {
      return entry && typeof entry.data === "string" && entry.data.length <= 1000000 &&
        /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(entry.data);
    });
    if (entries.some(function(entry) { return entry.quality === 2; })) {
      entries = entries.filter(function(entry) { return entry.quality === 2; });
    }
    var match = entries.find(function(entry) { return entry.url === wantedUrl; });
    return match ? match.data : null;
  } catch (error) { return null; }
}

function startupBackground() {
  return "#000 " + (Startup_Poster ? 'url("' + Startup_Poster + '")' : "none") +
    " center / cover no-repeat fixed";
}

function makePosterCanvas(source) {
  var width = source.videoWidth || source.naturalWidth || source.width;
  var height = source.videoHeight || source.naturalHeight || source.height;
  if (!width || !height) throw new Error("No decoded image for poster");
  var thumbnail = document.createElement("canvas");
  var scale = Math.min(1, 1920 / Math.max(width, height));
  thumbnail.width = Math.max(1, Math.round(width * scale));
  thumbnail.height = Math.max(1, Math.round(height * scale));
  thumbnail.getContext("2d").drawImage(source, 0, 0, thumbnail.width, thumbnail.height);
  return thumbnail;
}

function saveStartupPoster(source, url, config) {
  if (cacheOptions(config).enabled === false) return;
  try {
    // Capture the original video, not the reduced 1280px playback canvas.
    var thumbnail = makePosterCanvas(source);
    var data = thumbnail.toDataURL("image/jpeg", 0.92);
    if (data.length > 1000000) data = thumbnail.toDataURL("image/jpeg", 0.86);
    if (data.length > 1000000) return;
    var entries = JSON.parse(window.localStorage.getItem(startupPosterKey()) || "[]");
    if (!Array.isArray(entries)) entries = [];
    // Remove old low-resolution previews on the first successful new capture.
    entries = entries.filter(function(entry) {
      return entry && entry.quality === 2 && entry.url !== url && typeof entry.data === "string";
    }).slice(-2);
    entries.push({ url: url, data: data, quality: 2, width: thumbnail.width, height: thumbnail.height });
    while (entries.length > 1 && entries.reduce(function(total, entry) { return total + entry.data.length; }, 0) > 1600000) {
      entries.shift();
    }
    // Storage quotas vary: keep fewer sharp pictures rather than shrinking them.
    while (entries.length) {
      try {
        window.localStorage.setItem(startupPosterKey(), JSON.stringify(entries));
        window.localStorage.setItem(startupPosterKey() + ":selected", url);
        Startup_Poster_Url = url;
        Startup_Poster = data;
        break;
      } catch (error) {
        if (entries.length === 1) throw error;
        entries.shift();
      }
    }
  } catch (error) {
    DEBUG_MESSAGE("Cannot save startup image (storage unavailable or cross-origin video)", error);
  }
}

// Paint the document floor as soon as this resource executes, before hass arrives.
// The browser/HA startup screen BEFORE this script executes is controlled by HA's theme.
function setPageBlack(active) {
  var style = document.getElementById("animated-bg-page-style");
  if (active && !style) {
    style = document.createElement("style");
    style.id = "animated-bg-page-style";
    style.textContent = "html, body, home-assistant { background: " + startupBackground() + " !important; }";
    (document.head || document.documentElement).appendChild(style);
  } else if (!active && style) {
    style.remove();
  }
}

setPageBlack(true);

//state tracking variables
let Previous_State;
let Previous_Entity;
let Previous_Url;
let Previous_Config;
let Previous_Last_Updated;

function STATUS_MESSAGE(message, force) {
  if (!Debug_Mode) {
    console.log(Log_Prefix + message);
  }
  else {
    if (force) {
      console.log(Debug_Prefix + message);
    }
  }
}

function DEBUG_MESSAGE(message, object, only_if_view_not_loaded) {
  if (Debug_Mode) {
    if (only_if_view_not_loaded && View_Loaded) {
      return;
    }
    console.log(Debug_Prefix + message);
    if (object) {
      console.log(object);
    }
  }
}

function randomIntFromInterval(min, max) { // min and max included
  return Math.floor(Math.random() * (max - min + 1) + min);
}

//reset all DOM variables
function getVars() {
  View = null;
  Lovelace = null;
  Animated_Config = null;
  Panel_Holder = null;
  Root = document.querySelector("home-assistant");
  Header = Root;
  Root = Root && Root.shadowRoot;
  Root = Root && Root.querySelector("home-assistant-main");
  Root = Root && Root.shadowRoot;
  Root = Root && Root.querySelector("app-drawer-layout partial-panel-resolver, ha-drawer partial-panel-resolver");

  Root = (Root && Root.shadowRoot) || Root;
  Root = Root && Root.querySelector("ha-panel-lovelace");
  if (Root) {
    Panel_Holder = Root.shadowRoot;
  }
  Root = Root && Root.shadowRoot;
  Root = Root && Root.querySelector("hui-root");
  Hui = Root;

  if (Root) {
    Lovelace = Root.lovelace;
    if (Lovelace) {
      Animated_Config = Lovelace.config.animated_background;
    }
    View = Root.shadowRoot.getElementById("view");
  }
}

//Mutation observer to set the background of views to transparent each time a new tab is selected
var View_Observer = new MutationObserver(function (mutations) {
  mutations.forEach(function (mutation) {
    if (mutation.addedNodes.length > 0) {
      if (!currentConfig() && View_Loaded) {
        DEBUG_MESSAGE("No configuration found for this view");
      }
      View_Loaded = false;
      clearMemes();
      clearRefreshTimer();
      renderBackgroundHTML();
    }
  });
});

//Mutation observer to refresh video on HA refresh
var Hui_Observer = new MutationObserver(function (mutations) {
  mutations.forEach(function (mutation) {
    if (mutation.addedNodes.length > 0) {
      DEBUG_MESSAGE("Proof that this observer is not useless");
      renderBackgroundHTML();
    }
  });
});

//Mutation observer to reload on dashboard change
var Panel_Observer = new MutationObserver(function (mutations) {
  mutations.forEach(function (mutation) {
    if (mutation.removedNodes.length > 0) {
      if (mutation.removedNodes[0].nodeName.toLowerCase() == "hui-editor") {
        restart();
      }
    }
  });
});

//Current known support: iphone, ipad (if set to mobile site option), windows, macintosh, android
function deviceIncluded(element, index, array) {
  return navigator.userAgent.toLowerCase().includes(element.toLowerCase());
}

//return the currently selected lovelace view
function currentViewPath() {
  return window.location.pathname.split('/')[2];
}

//return group config by name if it exists
function getGroupConfig(name) {
  var return_config = null;
  if (name == "none") {
    return { enabled: false, reason: "current group is set to 'none'" };
  }
  if (Animated_Config.groups) {
    Animated_Config.groups.forEach(group => {
      if (group.name) {
        if (group.name == name) {
          if (group.config) {
            return_config = group.config;
          }
        }
      }
    })
  }
  return return_config;
}

//return the current view configuration or null if none is found
function currentConfig() {
  var current_view_path = currentViewPath();
  var return_config = null;
  if (current_view_path == undefined) {
    return return_config;
  }

  if (Animated_Config) {
    if (Animated_Config.entity || Animated_Config.default_url) {
      return_config = Animated_Config;
    }


    if (Animated_Config.views) {
      Animated_Config.views.forEach(view => {
        if (view.path == current_view_path) {
          if (view.config) {
            return_config = view.config;
          }
          else {
            STATUS_MESSAGE("Error, defined view has no config", true);
          }
        }
      });
    }

    var current_view_path = currentViewPath();
    var current_view_config = Lovelace.config.views[Lovelace.current_view];
    if (Lovelace && current_view_path) {
      for (var i = 0; Lovelace.config.views.length > i; i++) {
        if (Lovelace.config.views[i].path == current_view_path) {
          current_view_config = Lovelace.config.views[i];
        }
        else {
          if (i.toString() == current_view_path.toString()) {
            current_view_config = Lovelace.config.views[i];
          }
        }
      }

      if (current_view_config) {
        var potential_config = getGroupConfig(current_view_config.animated_background);
        if (potential_config) {
          return_config = potential_config;
        }
      }
    }

    if (return_config) {
      if (return_config.entity) {
        var current_state = getEntityState(return_config.entity);
        var current_url = return_config.state_url && return_config.state_url[current_state];
        if (current_url) {
          if (current_url == "none") {
            return_config = { enabled: false, reason: "current state('" + current_state + "') state_url is set to 'none'", entity: return_config.entity, default_url: return_config.default_url, state_url: return_config.state_url };
          }
        }
      }

    }
  }
  return return_config;
}

//logic for checking if enabled in configuration
function enabled() {
  var temp_enabled = false;
  if (Animated_Config) {
    if (Animated_Config.default_url || Animated_Config.entity || Animated_Config.views || Animated_Config.groups) {
      temp_enabled = true;
    }
  }

  if (temp_enabled == false) {
    return false;
  }

  var current_config = currentConfig();

  if (!Haobj) {
    return false;
  }

  if (!current_config) {
    return false;
  }

  //Root configuration exceptions
  if (Animated_Config.excluded_devices) {
    if (Animated_Config.excluded_devices.some(deviceIncluded)) {
      if (temp_enabled) {
        DEBUG_MESSAGE("Current device is excluded", null, true);
        temp_enabled = false;
      }
    }
  }

  if (Animated_Config.excluded_users) {
    if (Animated_Config.excluded_users.map(username => username.toLowerCase()).includes(Haobj.user.name.toLowerCase())) {
      if (temp_enabled) {
        DEBUG_MESSAGE("Current user: " + Haobj.user.name + " is excluded", null, true);
        temp_enabled = false;
      }
    }
  }

  if (Animated_Config.included_users) {
    if (Animated_Config.included_users.map(username => username.toLowerCase()).includes(Haobj.user.name.toLowerCase())) {
      temp_enabled = true;
    }
    else {
      if (temp_enabled) {
        DEBUG_MESSAGE("Current user: " + Haobj.user.name + " is not included", null, true);
        temp_enabled = false;
      }
    }
  }

  if (Animated_Config.included_devices) {
    if (Animated_Config.included_devices.some(deviceIncluded)) {
      temp_enabled = true;
    }
    else {
      if (temp_enabled) {
        DEBUG_MESSAGE("Current device is not included", null, true);
        temp_enabled = false;
      }
    }
  }

  //Current config overrides (only does anything if curre_config and Animated_Config are different)
  if (current_config.excluded_devices) {
    if (current_config.excluded_devices.some(deviceIncluded)) {
      if (temp_enabled) {
        DEBUG_MESSAGE("Current device is excluded", null, true);
        temp_enabled = false;
      }
    }
  }

  if (current_config.excluded_users) {
    if (current_config.excluded_users.map(username => username.toLowerCase()).includes(Haobj.user.name.toLowerCase())) {
      if (temp_enabled) {
        DEBUG_MESSAGE("Current user: " + Haobj.user.name + " is excluded", null, true);
        temp_enabled = false;
      }
    }
  }

  if (current_config.included_users) {
    if (current_config.included_users.map(username => username.toLowerCase()).includes(Haobj.user.name.toLowerCase())) {
      temp_enabled = true;
    }
    else {
      if (temp_enabled) {
        DEBUG_MESSAGE("Current user: " + Haobj.user.name + " is not included", null, true);
        temp_enabled = false;
      }
    }
  }

  if (current_config.included_devices) {
    if (current_config.included_devices.some(deviceIncluded)) {
      temp_enabled = true;
    }
    else {
      if (temp_enabled) {
        DEBUG_MESSAGE("Current device is not included", null, true);
        temp_enabled = false;
      }
    }
  }

  if (current_config.enabled == false) {
    temp_enabled = false;
  }
  if (current_config.enabled == true) {
    temp_enabled = true;
  }

  return temp_enabled;
}


//returns selected entity's current state if it is available
function getEntityState(entity) {
  var return_state = null;
  if (Haobj) {
    if (Haobj.states[entity]) {
      return_state = Haobj.states[entity].state;
    }
  }

  return return_state;
}

//main render function
function renderBackgroundHTML() {
  Opacity = 99;
  var current_config = currentConfig();
  var resolved_opacity = current_config && current_config.opacity !== undefined ? current_config.opacity : (Animated_Config ? Animated_Config.opacity : 99);
  if (parseInt(resolved_opacity) > 0) {
    Opacity = resolved_opacity;
  }
  var state_url = "";
  var temp_enabled = true;
  //rerender background if entity has changed (to avoid no background refresh if the new entity happens to have the same state)
  if (current_config && current_config.entity && Previous_Entity != current_config.entity) {
    Previous_State = null;
  }

  if (current_config != Previous_Config) {
    Previous_State = null;
  }

  //get state of config object
  if (current_config) {
    if (current_config.entity && current_config.state_url) {
      Previous_Entity = current_config.entity;
      var current_state = getEntityState(current_config.entity);
      if (current_config.state_url[current_state]) {
        if (Previous_State != current_state) {
          View_Loaded = false;
          DEBUG_MESSAGE("Configured entity " + current_config.entity + " is now " + current_state, true);
          if (current_config.state_url) {
            var url = current_config.state_url[current_state];
            if (Array.isArray(url)) {
              state_url = url[randomIntFromInterval(0, url.length - 1)];
            }
            else {
              state_url = current_config.state_url[current_state];
            }
          }
          Previous_State = current_state;
          if (Haobj && Haobj.states[current_config.entity]) {
            Previous_Last_Updated = Haobj.states[current_config.entity].last_updated;
          }
        }
      }
      else {
        DEBUG_MESSAGE("No state_url found for the current state '" + current_state + "'. Attempting to set default_url")
        Previous_State = current_state;
        Previous_Url = null;
        var url = current_config.default_url;
        if (url) {
          if (Array.isArray(url)) {
            state_url = url[randomIntFromInterval(0, url.length - 1)];
          }
          else {
            state_url = url;
          }
        }
        else {
          if (!current_config.reason) {
            DEBUG_MESSAGE("No default_url found, restoring lovelace theme")
          }
          temp_enabled = false;
        }
      }
    }
    else {
      var url = current_config.default_url;
      if (url) {
        if (Array.isArray(url)) {
          state_url = url[randomIntFromInterval(0, url.length - 1)];
        }
        else {
          state_url = url;
        }
      }
      else {
        if (!current_config.reason) {
          DEBUG_MESSAGE("No default_url found, restoring lovelace theme")
        }
        temp_enabled = false;
      }
    }
  }
  else {
    temp_enabled = false;
  }

  if (temp_enabled) {
    temp_enabled = enabled();
  }

  if (!temp_enabled || !current_config) {
    processDefaultBackground(false);
    cleanupDOM();
    clearRefreshTimer();
    return;
  }

  Previous_Config = current_config;

  if (current_config.refresh_interval && !Refresh_Timer) {
    Refresh_Timer = setInterval(function() {
      Previous_State = null;
      Previous_Url = null;
      renderBackgroundHTML();
    }, current_config.refresh_interval * 60 * 1000);
  } else if (!current_config.refresh_interval) {
    clearRefreshTimer();
  }

  if (Hui) {
    var wrap = Hui.shadowRoot.getElementById("background-video");
    if (!wrap) {
      var style = document.createElement("style");
      style.id = "animated-bg-style";
      style.textContent = `
        :host {
          isolation: isolate;
          background: ${startupBackground()} !important;
          --lovelace-background: transparent !important;
        }
        #view, hui-view-background { background: transparent !important; }
        #background-video {
          position: fixed; inset: 0; width: 100vw; height: 100vh;
          background: #000; z-index: -1; pointer-events: none;
          overflow: hidden;
        }
        #background-video canvas, #background-video img {
          position: absolute; inset: 0; width: 100%; height: 100%;
          object-fit: cover; background: #000; visibility: hidden;
          pointer-events: none;
        }
        #background-video video {
          position: absolute !important; left: 0 !important; top: 0 !important;
          width: 1px !important; height: 1px !important;
          visibility: hidden !important; opacity: 0 !important;
          pointer-events: none !important;
        }
        #background-video video::-webkit-media-controls,
        #background-video video::-webkit-media-controls-start-playback-button {
          display: none !important; -webkit-appearance: none;
        }
      `;
      if (Opacity < 99) {
        style.textContent += `
          hui-masonry-view, hui-sections-view, hui-panel-view {
            opacity: ${Number(Opacity) / 100};
          }`;
      }
      wrap = document.createElement("div");
      wrap.id = "background-video";
      wrap.dataset.version = Animated_Background_Version;
      wrap.style.background = startupBackground();
      wrap.setAttribute("aria-hidden", "true");
      Hui.shadowRoot.appendChild(style);
      Hui.shadowRoot.appendChild(wrap);
      Styled_Roots.add(Hui.shadowRoot);
    }
    setPageBlack(true);
    // Reuse the selected URL when HA recreates the view without a state change.
    var selected_url = state_url || Previous_Url;
    if (selected_url && (!Active_Media || selected_url !== Previous_Url)) {
      Previous_Url = selected_url;
      setBackgroundMedia(wrap, selected_url, current_config);
    }
  }

  // Clear theme backgrounds in the same task as mounting the black floor.
  processDefaultBackground(true);

  // transparent for top Panel - evaluated on every render
  // Fall back to root Animated_Config for top-level settings not present in group/view configs
  var transparent_panel = current_config.transparent_panel !== undefined ? current_config.transparent_panel : (Animated_Config ? Animated_Config.transparent_panel : false);
  if (transparent_panel) {
    if (!Hui.shadowRoot.getElementById('animated-bg-panel-style')) {
      var ha_style = document.createElement('style');
      ha_style.id = 'animated-bg-panel-style';
      ha_style.innerHTML = `
        .header {
          background-color: transparent !important;
        }
        .toolbar {
          background-color: transparent !important;
        }`;
      Hui.shadowRoot.appendChild(ha_style);
    }
  }
  else {
    var panelStyle = Hui.shadowRoot.getElementById('animated-bg-panel-style');
    if (panelStyle) panelStyle.remove();
  }
}

function cacheOptions(config) {
  var root = Animated_Config && Animated_Config.video_cache;
  var local = config && config.video_cache;
  return Object.assign({ enabled: true, refresh_hours: 24, max_entries: 32 }, root, local);
}

// Persistent, per-browser cache. Expired videos remain usable while refreshed.
async function downloadVideo(cache, url, options) {
  if (Video_Downloads.has(url)) return Video_Downloads.get(url);
  if ((Video_Retry_After.get(url) || 0) > Date.now()) return null;
  var task = (async function() {
    var controller = new AbortController();
    var timeout = setTimeout(function() { controller.abort(); }, 20000);
    try {
      var response = await fetch(url, {
        mode: "cors", credentials: "same-origin", cache: "no-cache",
        signal: controller.signal
      });
      if (!response.ok || response.status === 206 || response.type === "opaque") {
        throw new Error("Video download failed: " + response.status);
      }
      var blob = await response.blob();
      if (!blob.size || (blob.type && !/^(video\/|application\/octet-stream)/i.test(blob.type))) {
        throw new Error("Response is not a video");
      }
      // A storage failure should not prevent playing the downloaded video.
      try {
        await cache.put(url, new Response(blob, { headers: {
          "Content-Type": blob.type || "application/octet-stream",
          "X-Animated-Cached-At": String(Date.now())
        }}));
        var keys = await cache.keys();
        var limit = Math.max(1, Math.floor(Number(options.max_entries) || 8));
        var excess = keys.length - limit;
        for (var key of keys) {
          if (excess <= 0) break;
          if (key.url !== url) { await cache.delete(key); excess--; }
        }
      } catch (error) {
        DEBUG_MESSAGE("Cannot persist video cache", error);
      }
      Video_Retry_After.delete(url);
      return blob;
    } catch (error) {
      // Avoid repeatedly fetching a CORS-blocked or unavailable source.
      Video_Retry_After.set(url, Date.now() + 5 * 60 * 1000);
      DEBUG_MESSAGE("Video cache unavailable; retaining cached video or using source URL", error);
      return null;
    } finally {
      clearTimeout(timeout);
    }
  })();
  Video_Downloads.set(url, task);
  try { return await task; }
  finally { Video_Downloads.delete(url); }
}

async function cachedVideo(url, config) {
  var options = cacheOptions(config);
  if (options.enabled === false || !window.isSecureContext || !window.caches) return null;
  try {
    var absolute = new URL(url, document.baseURI);
    if (!/^https?:$/.test(absolute.protocol)) return null;
    absolute.hash = "";
    var cache = await caches.open(Video_Cache_Name);
    var response = await cache.match(absolute.href);
    if (response) {
      var blob = await response.blob();
      if (blob.size) {
        var age = Date.now() - Number(response.headers.get("X-Animated-Cached-At") || 0);
        var hours = Number(options.refresh_hours);
        if (!Number.isFinite(hours) || hours <= 0) hours = 24;
        if (age >= hours * 3600000) {
          // The next selection/reload uses the updated copy, without interrupting playback.
          void downloadVideo(cache, absolute.href, options);
        }
        return blob;
      }
    }
    return await downloadVideo(cache, absolute.href, options);
  } catch (error) {
    DEBUG_MESSAGE("Cannot read video cache; using source URL", error);
    return null;
  }
}

function posterCacheEnabled(config) {
  return cacheOptions(config).enabled !== false && window.isSecureContext && !!window.caches;
}

async function storePoster(blob, url, config) {
  if (!blob || !blob.size || !posterCacheEnabled(config)) return;
  try {
    var key = new URL(url, document.baseURI);
    if (!/^https?:$/.test(key.protocol)) return;
    key.hash = "";
    var cache = await caches.open(Poster_Cache_Name);
    await cache.put(key.href, new Response(blob, { headers: { "Content-Type": blob.type } }));
    var keys = await cache.keys();
    var limit = Math.max(1, Math.floor(Number(cacheOptions(config).max_entries) || 8));
    var excess = keys.length - limit;
    for (var entry of keys) {
      if (excess <= 0) break;
      if (entry.url !== key.href) { await cache.delete(entry); excess--; }
    }
  } catch (error) {
    DEBUG_MESSAGE("Cannot save loading frame", error);
  }
}

function saveCanvasPoster(canvas, url, config, originalVideo) {
  var source = originalVideo || canvas;
  saveStartupPoster(source, url, config);
  if (!posterCacheEnabled(config)) return;
  try {
    makePosterCanvas(source).toBlob(function(blob) { void storePoster(blob, url, config); }, "image/jpeg", 0.92);
  } catch (error) {
    // Direct cross-origin streams may taint the canvas. Playback still works.
    DEBUG_MESSAGE("Loading frame cannot be exported from this source", error);
  }
}

// Migration from older versions: extract a random frame from a cached video,
// using only its local blob. This decoder is detached and is never displayed.
function extractCachedFrame(blob, job) {
  return new Promise(function(resolve) {
    var decoder = document.createElement("video");
    var objectURL = URL.createObjectURL(blob);
    var done = false;
    var finish = function(result) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      job.cancel = null;
      decoder.onloadedmetadata = decoder.onseeked = decoder.onerror = null;
      decoder.removeAttribute("src");
      decoder.load();
      URL.revokeObjectURL(objectURL);
      resolve(result || null);
    };
    var timeout = setTimeout(function() { finish(null); }, 3000);
    job.cancel = function() { finish(null); };
    decoder.muted = true;
    decoder.playsInline = true;
    decoder.preload = "auto";
    decoder.onloadedmetadata = function() {
      if (!Number.isFinite(decoder.duration) || decoder.duration <= 0) { finish(null); return; }
      // Stay away from the final boundary and ask the decoder for a real seek.
      decoder.currentTime = decoder.duration * (0.05 + Math.random() * 0.9);
    };
    decoder.onseeked = function() {
      try {
        if (decoder.readyState < 2 || !decoder.videoWidth || !decoder.videoHeight) { finish(null); return; }
        makePosterCanvas(decoder).toBlob(finish, "image/jpeg", 0.92);
      } catch (error) { finish(null); }
    };
    decoder.onerror = function() { finish(null); };
    decoder.src = objectURL;
  });
}

async function loadingPosterFor(url, config, wanted, job) {
  if (!posterCacheEnabled(config)) return null;
  try {
    var key = new URL(url, document.baseURI).href;
    var posters = await caches.open(Poster_Cache_Name);
    var response = await posters.match(key);
    if (!wanted()) return null;
    if (response) return await response.blob();
    // Migrate only this film's old browser cache, never another video's frame.
    var videos = await caches.open(Video_Cache_Name);
    var videoResponse = await videos.match(key);
    if (!videoResponse || !wanted()) return null;
    var videoBlob = await videoResponse.blob();
    if (!wanted()) return null;
    var poster = await extractCachedFrame(videoBlob, job);
    if (poster && wanted()) void storePoster(poster, url, config);
    return poster;
  } catch (error) {
    DEBUG_MESSAGE("No matching cached loading frame available", error);
    return null;
  }
}

function showLoadingPoster(wrap, url, config, wanted) {
  // Once the selection is known, never keep a preview from another film.
  var matchingStartup = readStartupPoster(url);
  try { window.localStorage.setItem(startupPosterKey() + ":selected", url); } catch (error) {}
  Startup_Poster_Url = url;
  Startup_Poster = matchingStartup;
  wrap.style.background = "#000 " + (matchingStartup ? 'url("' + matchingStartup + '")' : "none") +
    " center / cover no-repeat fixed";
  if (matchingStartup) return;
  if (!posterCacheEnabled(config)) return;
  var poster = document.createElement("img");
  poster.id = "animated-bg-loading-frame";
  poster.alt = "";
  poster.style.visibility = "hidden";
  var objectURL = null;
  var job = { cancel: null };
  var disposed = false;
  var cleanup = function() {
    disposed = true;
    if (job.cancel) job.cancel();
    poster.remove();
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = null;
  };
  Active_Poster_Cleanup = cleanup;
  poster.addEventListener("load", function() {
    if (!disposed && wanted()) {
      poster.style.visibility = "visible";
      saveStartupPoster(poster, url, config);
    }
  });
  poster.addEventListener("error", cleanup);
  wrap.appendChild(poster);
  void loadingPosterFor(url, config, function() { return !disposed && wanted(); }, job).then(function(blob) {
    if (!blob || disposed || !wanted()) return;
    objectURL = URL.createObjectURL(blob);
    poster.src = objectURL;
  });
}

function releaseBackgroundMedia() {
  Media_Generation++;
  if (Active_Poster_Cleanup) Active_Poster_Cleanup();
  Active_Poster_Cleanup = null;
  if (Active_Frame !== null) cancelAnimationFrame(Active_Frame);
  Active_Frame = null;
  if (Active_Canvas) Active_Canvas.remove();
  Active_Canvas = null;
  if (Active_Media) {
    var old = Active_Media;
    Active_Media = null;
    if (old.tagName === "VIDEO") {
      old.pause();
      old.removeAttribute("src");
      old.load();
    }
    old.remove();
  }
  if (Active_Object_URL) URL.revokeObjectURL(Active_Object_URL);
  Active_Object_URL = null;
}

async function setBackgroundMedia(wrap, url, config) {
  releaseBackgroundMedia();
  var generation = Media_Generation;
  var isVideo = !!urlIsVideo(url);
  var media = document.createElement(isVideo ? "video" : "img");
  var surface = isVideo ? document.createElement("canvas") : media;
  var context = isVideo ? surface.getContext("2d", { alpha: false }) : null;
  var playing = false;
  var lastFrameTime = -Infinity;
  var lastMediaTime = -1;
  var hasVideoFrame = false;
  Active_Media = media;
  if (isVideo) Active_Canvas = surface;
  surface.style.visibility = "hidden";
  surface.style.background = "#000";
  var active = function() { return generation === Media_Generation && wrap.isConnected; };
  // Buffering at the loop boundary must preserve the last decoded frame.
  var holdFrame = function() {
    playing = false;
    if (active() && Active_Frame !== null) {
      cancelAnimationFrame(Active_Frame);
      Active_Frame = null;
    }
  };
  var hide = function() {
    holdFrame();
    surface.style.visibility = "hidden";
  };
  // Never expose the <video>: Android's native overlay is not part of a canvas frame.
  // Optional poster export is separate; cross-origin playback does not require it.
  var drawFrame = function(now) {
    if (!active()) return;
    Active_Frame = null;
    if (media.error || media.paused) {
      hide();
      return;
    }
    if (!playing || media.ended) {
      if (media.loop) holdFrame();
      else hide();
      return;
    }
    if (!media.seeking && media.readyState >= 2 && media.videoWidth && media.videoHeight &&
        now - lastFrameTime >= 1000 / 30 && media.currentTime !== lastMediaTime) {
      try {
        // Bound canvas work on tablets; preserve the source aspect ratio for object-fit.
        var scale = Math.min(1, 1280 / Math.max(media.videoWidth, media.videoHeight));
        var width = Math.max(1, Math.round(media.videoWidth * scale));
        var height = Math.max(1, Math.round(media.videoHeight * scale));
        if (surface.width !== width || surface.height !== height) {
          surface.width = width;
          surface.height = height;
        }
        context.drawImage(media, 0, 0, width, height);
        // Only a successfully copied decoded frame may replace the black floor.
        surface.style.visibility = "visible";
        if (!hasVideoFrame) {
          hasVideoFrame = true;
          if (Active_Poster_Cleanup) Active_Poster_Cleanup();
          Active_Poster_Cleanup = null;
          saveCanvasPoster(surface, url, config, media);
        }
        lastFrameTime = now;
        lastMediaTime = media.currentTime;
      } catch (error) {
        // A temporary decode gap must not hide a frame already on the canvas.
        DEBUG_MESSAGE("Cannot draw video frame; retaining previous frame", error);
      }
    }
    Active_Frame = requestAnimationFrame(drawFrame);
  };
  var play = function() {
    try {
      var result = media.play();
      if (result) {
        result.catch(function(error) {
          hide();
          DEBUG_MESSAGE("Autoplay blocked; keeping black background", error);
        });
      }
    } catch (error) {
      hide();
      DEBUG_MESSAGE("Cannot start video; keeping black background", error);
    }
  };
  if (isVideo) {
    surface.id = "animated-bg-canvas";
    media.id = "cinemagraph";
    // Inline styles apply before insertion, even if HA recreates its shadow styles.
    media.style.cssText = "position:absolute!important;left:0!important;top:0!important;" +
      "width:1px!important;height:1px!important;visibility:hidden!important;" +
      "opacity:0!important;pointer-events:none!important;";
    media.autoplay = true;
    media.loop = true;
    media.muted = true;
    media.defaultMuted = true;
    media.controls = false;
    media.playsInline = true;
    media.preload = "auto";
    media.setAttribute("muted", "");
    media.setAttribute("playsinline", "");
    media.setAttribute("webkit-playsinline", "");
    media.setAttribute("disablepictureinpicture", "");
    media.setAttribute("disableremoteplayback", "");
    media.setAttribute("aria-hidden", "true");
    media.tabIndex = -1;
    media.addEventListener("playing", function() {
      if (!active() || !context) return;
      playing = true;
      lastMediaTime = -1;
      if (Active_Frame === null) Active_Frame = requestAnimationFrame(drawFrame);
    });
    ["pause", "emptied"].forEach(function(event) {
      media.addEventListener(event, hide);
    });
    media.addEventListener("waiting", holdFrame);
    media.addEventListener("ended", function() {
      if (media.loop) holdFrame();
      else hide();
    });
    media.addEventListener("error", function() {
      hide();
      if (active() && Active_Object_URL) {
        URL.revokeObjectURL(Active_Object_URL);
        Active_Object_URL = null;
        media.src = url;
        play();
      }
    });
    showLoadingPoster(wrap, url, config, function() { return active() && !hasVideoFrame; });
    wrap.appendChild(surface);
  } else {
    media.alt = "";
    media.addEventListener("load", function() {
      if (active()) surface.style.visibility = "visible";
    });
    media.addEventListener("error", hide);
  }
  wrap.appendChild(media);
  if (isVideo && !context) {
    DEBUG_MESSAGE("Canvas unavailable; keeping black background");
    return;
  }
  var blob = isVideo ? await cachedVideo(url, config) : null;
  // A different view may have been selected during the download.
  if (!active()) return;
  if (blob) Active_Object_URL = URL.createObjectURL(blob);
  media.src = Active_Object_URL || url;
  if (isVideo) play();
}

function urlIsVideo(url) {
  if (!url || typeof url !== "string") {
    return false;
  }

  // Normalize URL/path and ignore query strings/hash fragments.
  var clean_url = url.split("?")[0].split("#")[0].toLowerCase();
  var last_dot = clean_url.lastIndexOf(".");
  if (last_dot === -1) {
    return false;
  }

  var extension = clean_url.slice(last_dot + 1);
  if (extension === "mp4" || extension === "webm") {
    return extension;
  }

  return false;
}

//removes lovelace theme background
function removeDefaultBackground(node, current_config) {
  var background = 'transparent';
  if (current_config && current_config.background) {
    background = current_config.background;
  }
  if (node.style.background != background) {
    node.style.background = background;
  }
}

//restores lovelace theme background
function restoreDefaultBackground(node) {
  node.style.background = null;
}


//remove background every 100 milliseconds for 2 seconds because race condition memes
function applyViewBackground(temp_enabled) {
  if (!View) return;
  var config = currentConfig();
  View.querySelectorAll("hui-view, hui-panel-view, hui-masonry-view, hui-sections-view").forEach(function(node) {
    if (temp_enabled && config) removeDefaultBackground(node, config);
    else restoreDefaultBackground(node);
  });
}

function processDefaultBackground(temp_enabled) {
  applyViewBackground(temp_enabled);
  if (!Meme_Remover) {
    Meme_Remover = setInterval(() => {
      getVars();
      applyViewBackground(temp_enabled && enabled());
      View_Loaded = !!View;
      Meme_Count++;
      if (Meme_Count > 20) {
        clearMemes();
        Meme_Count = 0;
      }

      Loaded = true;
    }, 100);
  }
}

function clearMemes() {
  clearInterval(Meme_Remover);
  Meme_Remover = null;
}

function clearRefreshTimer() {
  clearInterval(Refresh_Timer);
  Refresh_Timer = null;
}

function setDebugMode() {
  if (Animated_Config) {
    if (Animated_Config.debug) {
      Debug_Mode = Animated_Config.debug;
      if (Animated_Config.display_user_agent) {
        if (Animated_Config.display_user_agent == true) {
          alert(navigator.userAgent);
        }
      }
    }
    else {
      Debug_Mode = false;
    }
  }
  else {
    Debug_Mode = false;
  }
}

function cleanupDOM(keepBlack) {
  releaseBackgroundMedia();
  Previous_Url = null;
  Previous_State = null;
  [Root, Hui].forEach(function(node) {
    if (node && node.shadowRoot) Styled_Roots.add(node.shadowRoot);
  });
  Styled_Roots.forEach(function(root) {
    ["background-video", "animated-bg-style", "animated-bg-panel-style"].forEach(function(id) {
      var element = root.getElementById(id);
      if (element) element.remove();
    });
  });
  Styled_Roots.clear();
  if (!keepBlack) setPageBlack(false);
}

//main function
function run() {
  getVars();
  if (!Hui || !View || !Header || typeof Header.provideHass !== "function") {
    restart();
    return;
  }
  setDebugMode();
  STATUS_MESSAGE("Starting");
  DEBUG_MESSAGE("Starting, Debug mode enabled");
  if (!Loaded) {
    if (!currentConfig()) {
      if (Debug_Mode) {
        DEBUG_MESSAGE("No configuration found");
      }
      else {
        STATUS_MESSAGE("No configuration found");
      }
    }
  }

  //subscribe to hass object to detect state changes
  if (!Haobj) {
    document.querySelector("home-assistant").provideHass({
      set hass(value) {
        if (Haobj && Haobj.panelUrl != value.panelUrl) {
          restart();
        }
        Haobj = value;
        var current_config = currentConfig();
        if (Loaded) {
          if (current_config && current_config.entity) {
            var current_state = getEntityState(current_config.entity);
            var entity_data = Haobj.states[current_config.entity];
            var current_last_updated = entity_data ? entity_data.last_updated : null;
            var state_changed = Previous_State != current_state;
            var force_refresh = current_config.refresh_on_update && current_last_updated !== Previous_Last_Updated;
            if (state_changed || force_refresh) {
              if (force_refresh && !state_changed) {
                Previous_State = null;
                Previous_Url = null;
              }
              clearMemes();
              renderBackgroundHTML();
            }
          }

        }
        else {
          renderBackgroundHTML();
        }
      }
    });
  }
  else {
    if (!Loaded) {
      renderBackgroundHTML();
    }
  }

  if (!View) {
    restart();
    return;
  }

  View_Observer.observe(View, {
    characterData: true,
    childList: true,
    subtree: true,
    characterDataOldValue: true
  });

  Hui_Observer.disconnect();
  Hui_Observer.observe(Hui, {
    characterData: true,
    childList: true,
    subtree: true,
    characterDataOldValue: true
  });

  Panel_Observer.disconnect();
  Panel_Observer.observe(Panel_Holder, {
    characterData: true,
    childList: true,
    subtree: true,
    characterDataOldValue: true
  });
}

function restart() {
  cleanupDOM(true);
  clearRefreshTimer();
  clearInterval(Restart_Timer);
  Restart_Timer = setInterval(() => {
    getVars()
    if (Hui && View && Header && typeof Header.provideHass === "function") {
      clearInterval(Restart_Timer);
      Restart_Timer = null;
      Previous_Entity = null;
      Previous_State = null;
      Previous_Last_Updated = null;
      Loaded = false;
      View_Loaded = false;
      clearMemes();
      View_Observer.disconnect();
      run();
    }
  }, 200);
}

run();

console.info(
  '%c ANIMATED-BACKGROUND %c v' + Animated_Background_Version + ' ',
  'color: white; background: #526ecd; font-weight: 700;',
  'color: white; background: #1c1c1c; font-weight: 700;'
);
