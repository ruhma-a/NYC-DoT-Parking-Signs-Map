// Address / street search.
// An address is geocoded with NYC Planning Labs GeoSearch and its block is highlighted;
// a bare street name is looked up in zones/street_index.json and the whole street is highlighted.
// Uses map, selectedHour, styleCurbLine and buildPopupContent from index.html.
(function () {
  const GEOSEARCH_URL = 'https://geosearch.planninglabs.nyc/v2/autocomplete';
  const BOROUGHS = {
    manhattan: 'Manhattan',
    bronx: 'Bronx',
    brooklyn: 'Brooklyn',
    queens: 'Queens',
    staten_island: 'Staten Island'
  };
  const MAX_BLOCK_DISTANCE_M = 120;   // address to its own street's curb
  const MAX_ALIAS_DISTANCE_M = 60;    // when the geocoder's street name is not in our data
  const MAX_BLOCK_SPREAD_M = 300;
  const MAX_SUGGESTIONS = 8;
  const GEOSEARCH_CANDIDATES = 25;

  const form = document.getElementById('search-form');
  const input = document.getElementById('search-input');
  const list = document.getElementById('search-suggestions');
  const status = document.getElementById('search-status');
  const clearButton = document.getElementById('search-clear');

  // Results sit above the base curb layer, whenever that finishes loading
  map.createPane('search').style.zIndex = 450;
  const renderer = L.svg({ pane: 'search' });
  const resultLayer = L.layerGroup().addTo(map);
  let curbLayer = null;

  const zoneCache = {};
  let streetIndex = [];
  let suggestions = [];
  let activeIndex = -1;
  let typeTimer = null;
  let suggestRequest = 0;
  let searchRequest = 0;

  // --- street names ---

  const WORDS = {
    AVE: 'AVENUE', AV: 'AVENUE', RD: 'ROAD', BLVD: 'BOULEVARD', PL: 'PLACE', DR: 'DRIVE',
    LN: 'LANE', CT: 'COURT', PKWY: 'PARKWAY', TER: 'TERRACE', HWY: 'HIGHWAY', SQ: 'SQUARE',
    EXPY: 'EXPRESSWAY', TPKE: 'TURNPIKE', BWAY: 'BROADWAY'
  };
  const DIRECTIONS = { N: 'NORTH', S: 'SOUTH', E: 'EAST', W: 'WEST' };

  function normalizeStreet(name) {
    const tokens = String(name || '')
      .toUpperCase()
      .replace(/[.'’]/g, '')
      .replace(/(\d+)(ST|ND|RD|TH)\b/g, '$1')
      .split(/\s+/)
      .filter(Boolean);

    return tokens.map((token, i) => {
      const next = tokens[i + 1];
      if (i === 0 && DIRECTIONS[token] && next) return DIRECTIONS[token];
      // A leading ST means Saint; elsewhere it means Street
      if (token === 'ST') return i === 0 ? 'ST' : 'STREET';
      if (token === 'DR' && i === 0) return 'DR';
      return WORDS[token] || token;
    }).join(' ').replace(/^(AVENUE OF THE AMERICAS)$/, '6 AVENUE');
  }

  // "350 5th Ave" is an address; "168 Street" and "5th Ave" are street names
  function hasHouseNumber(text) {
    return /^\s*\d+(-\d+)?[A-Za-z]?\s+(?!(st|street|ave?|avenue|rd|road|pl|place|dr|drive)\b)\S/i.test(text);
  }

  function boroughFromText(text) {
    const lower = text.toLowerCase();
    return Object.keys(BOROUGHS).find(key => lower.includes(BOROUGHS[key].toLowerCase()));
  }

  // --- suggestions ---

  // The geocoder can rank "1 METROTECH CENTER" above "1 CENTRE STREET", so prefer the street as typed
  function addressRank(text, props) {
    const typed = normalizeStreet(text.split(',')[0].replace(/^\s*\d+(-\d+)?[A-Za-z]?\s+/, ''));
    const found = normalizeStreet(props.street);
    if (found === typed) return String(props.label).includes("'") ? 1 : 0;   // BROADWAY before B'WAY
    return found.startsWith(typed) ? 2 : 3;
  }

  function matchStreets(text) {
    const query = normalizeStreet(text.split(',')[0]);
    if (query.length < 2) return [];
    const wantedBorough = boroughFromText(text.split(',').slice(1).join(','));
    const matches = [];

    for (const street of streetIndex) {
      const rank = street.key === query ? 0
        : street.key.startsWith(query) ? 1
        : (' ' + street.key).includes(' ' + query) ? 2
        : -1;
      if (rank < 0) continue;
      for (const borough of street.boroughs) {
        if (wantedBorough && borough !== wantedBorough) continue;
        matches.push({ type: 'street', rank, name: street.name, borough });
      }
    }

    return matches
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
      .slice(0, MAX_SUGGESTIONS);
  }

  async function matchAddresses(text) {
    // Ties such as a street name shared by two boroughs go to the one nearest the current view
    const { lat, lng } = map.getCenter();
    const params = new URLSearchParams({
      text, size: GEOSEARCH_CANDIDATES, 'focus.point.lat': lat.toFixed(3), 'focus.point.lon': lng.toFixed(3)
    });
    const response = await fetch(`${GEOSEARCH_URL}?${params}`);
    if (!response.ok) throw new Error('Address lookup failed: ' + response.status);
    const data = await response.json();
    const seen = new Set();

    const features = hasHouseNumber(text)
      ? data.features.sort((a, b) => addressRank(text, a.properties) - addressRank(text, b.properties))
      : data.features;

    return features.map(feature => {
      const props = feature.properties;
      const borough = Object.keys(BOROUGHS).find(key => BOROUGHS[key] === props.borough);
      const [lng, lat] = feature.geometry.coordinates;
      return {
        type: 'address',
        label: props.label.replace(/, NY, USA$/, ''),
        street: props.street || '',
        borough,
        latlng: L.latLng(lat, lng)
      };
    }).filter(item => {
      // The geocoder repeats one building under street aliases such as BROADWAY / B'WAY
      const id = `${item.latlng.lat},${item.latlng.lng}`;
      if (!item.borough || seen.has(id)) return false;
      seen.add(id);
      return true;
    }).slice(0, MAX_SUGGESTIONS);
  }

  async function findSuggestions(text) {
    if (!hasHouseNumber(text)) {
      const streets = matchStreets(text);
      if (streets.length) return streets;
    }
    return matchAddresses(text);   // addresses and landmarks
  }

  function suggestionText(item) {
    return item.type === 'street'
      ? `${item.name} (whole street), ${BOROUGHS[item.borough]}`
      : item.label;
  }

  function showSuggestions(items) {
    suggestions = items;
    activeIndex = -1;
    list.textContent = '';
    items.forEach((item, i) => {
      const option = document.createElement('li');
      option.id = 'search-option-' + i;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = suggestionText(item);
      // mousedown fires before the input loses focus
      option.addEventListener('mousedown', event => {
        event.preventDefault();
        choose(item);
      });
      list.appendChild(option);
    });
    list.hidden = items.length === 0;
    input.setAttribute('aria-expanded', String(items.length > 0));
    input.removeAttribute('aria-activedescendant');
  }

  function hideSuggestions() {
    clearTimeout(typeTimer);
    suggestRequest++;
    showSuggestions([]);
  }

  function moveActive(step) {
    if (!suggestions.length) return;
    activeIndex = (activeIndex + step + suggestions.length) % suggestions.length;
    [...list.children].forEach((option, i) => {
      option.setAttribute('aria-selected', String(i === activeIndex));
    });
    input.setAttribute('aria-activedescendant', 'search-option-' + activeIndex);
    list.children[activeIndex].scrollIntoView({ block: 'nearest' });
  }

  // --- zone data ---

  function loadZones(borough) {
    if (!zoneCache[borough]) {
      zoneCache[borough] = fetch(`zones/zones_${borough}.geojson`)
        .then(response => {
          if (!response.ok) throw new Error('Could not load zones for ' + borough);
          return response.json();
        })
        .then(data => data.features)
        .catch(error => {
          delete zoneCache[borough];
          throw error;
        });
    }
    return zoneCache[borough];
  }

  // Metres from a point to a [lng, lat] polyline; flat-earth is fine at block scale
  function distanceToLine(latlng, coordinates) {
    const mx = 111320 * Math.cos(latlng.lat * Math.PI / 180);
    const my = 110540;
    const points = coordinates.map(([lng, lat]) => [(lng - latlng.lng) * mx, (lat - latlng.lat) * my]);
    let best = Math.hypot(...points[0]);
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const dx = points[i][0] - ax;
      const dy = points[i][1] - ay;
      const lengthSq = dx * dx + dy * dy;
      const t = lengthSq ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSq)) : 0;
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  }

  function nearest(features, latlng) {
    let feature = null;
    let distance = Infinity;
    for (const candidate of features) {
      const d = distanceToLine(latlng, candidate.geometry.coordinates);
      if (d < distance) {
        feature = candidate;
        distance = d;
      }
    }
    return { feature, distance };
  }

  const crossStreets = props => [props.from_street, props.to_street].sort().join('|');

  function findBlock(features, address) {
    const wanted = normalizeStreet(address.street);
    let onStreet = features.filter(f => normalizeStreet(f.properties.on_street) === wanted);
    let limit = MAX_BLOCK_DISTANCE_M;
    if (!onStreet.length) {
      onStreet = features;
      limit = MAX_ALIAS_DISTANCE_M;
    }

    const { feature, distance } = nearest(onStreet, address.latlng);
    if (distance > limit) return [];

    const street = feature.properties.on_street;
    const block = crossStreets(feature.properties);
    return onStreet.filter(f =>
      f.properties.on_street === street &&
      crossStreets(f.properties) === block &&
      distanceToLine(address.latlng, f.geometry.coordinates) <= MAX_BLOCK_SPREAD_M
    );
  }

  // --- drawing ---

  function escapeText(text) {
    const div = document.createElement('div');
    div.textContent = text == null ? '' : String(text);
    return div.innerHTML;
  }

  const tidy = text => String(text || '').split(/\s+/).join(' ');

  // Map the borough-file fields onto the names index.html styles and describes
  function toCurbFeature(feature) {
    const p = feature.properties;
    return {
      type: 'Feature',
      geometry: feature.geometry,
      properties: { ...p, order_desc: p.regulations, segment_id: p.SegmentID }
    };
  }

  function popupFor(feature) {
    const p = feature.properties;
    const content = buildPopupContent({
      properties: { order_desc: escapeText(p.order_desc), segment_id: escapeText(p.segment_id) }
    });
    return `<strong>${escapeText(tidy(p.on_street))}</strong><br/>
      <small>${escapeText(tidy(p.from_street))} to ${escapeText(tidy(p.to_street))}
      (${escapeText(p.side_of_street)} side)</small><br/>${content}`;
  }

  function draw(features) {
    const collection = features.map(toCurbFeature);
    L.geoJSON(collection, {
      pane: 'search',
      interactive: false,
      style: { renderer, color: '#2563eb', weight: 18, opacity: 0.45, lineCap: 'round' }
    }).addTo(resultLayer);

    curbLayer = L.geoJSON(collection, {
      pane: 'search',
      style: feature => ({ ...styleCurbLine(feature), renderer }),
      onEachFeature: (feature, layer) => layer.bindPopup(() => popupFor(feature))
    }).addTo(resultLayer);
    return curbLayer.getBounds();
  }

  function drawMarker(address) {
    L.circleMarker(address.latlng, {
      pane: 'search', renderer, radius: 9, color: '#ffffff', weight: 3, fillColor: '#2563eb', fillOpacity: 1
    }).bindTooltip(escapeText(address.label), { permanent: true, direction: 'top', offset: [0, -8] })
      .addTo(resultLayer);
  }

  function clearResults() {
    searchRequest++;
    map.closePopup();
    resultLayer.clearLayers();
    curbLayer = null;
    status.textContent = '';
  }

  async function choose(item) {
    hideSuggestions();
    clearResults();
    clearButton.hidden = false;
    input.value = suggestionText(item);
    input.blur();
    window.searchActive = true;   // stops the base layer from re-fitting over the result

    const request = searchRequest;
    status.textContent = `Loading ${BOROUGHS[item.borough]} curb data…`;
    if (item.type === 'address') {
      drawMarker(item);
      map.setView(item.latlng, 17);
    }

    let features;
    try {
      features = await loadZones(item.borough);
    } catch (error) {
      console.error(error);
      if (request === searchRequest) status.textContent = 'Could not load curb data. Try again.';
      return;
    }
    if (request !== searchRequest) return;

    if (item.type === 'street') {
      const matches = features.filter(f => tidy(f.properties.on_street) === item.name);
      map.fitBounds(draw(matches), { padding: [60, 60], maxZoom: 17 });
      status.textContent = `Highlighted ${item.name}, ${BOROUGHS[item.borough]}. Click a curb for its rules.`;
      return;
    }

    const block = findBlock(features, item);
    if (!block.length) {
      L.circle(item.latlng, {
        pane: 'search', renderer, radius: 80, color: '#2563eb', weight: 2, fillOpacity: 0.12, interactive: false
      }).addTo(resultLayer);
      status.textContent = 'No curb regulation data on this block. The surrounding area is marked.';
      return;
    }
    map.fitBounds(draw(block).extend(item.latlng), { padding: [60, 60], maxZoom: 18 });
    const p = block[0].properties;
    status.textContent =
      `${tidy(p.on_street)} between ${tidy(p.from_street)} and ${tidy(p.to_street)}. Click a curb for its rules.`;
  }

  // --- events ---

  async function refreshSuggestions() {
    const text = input.value.trim();
    const request = ++suggestRequest;
    if (text.length < 3) {
      showSuggestions([]);
      return [];
    }
    try {
      const items = await findSuggestions(text);
      if (request !== suggestRequest) return [];
      showSuggestions(items);
      status.textContent = items.length ? '' : 'No matching address or street in NYC.';
      return items;
    } catch (error) {
      console.error(error);
      if (request === suggestRequest) status.textContent = 'Address lookup is unavailable right now.';
      return [];
    }
  }

  input.addEventListener('input', () => {
    clearTimeout(typeTimer);
    clearButton.hidden = !input.value;
    typeTimer = setTimeout(refreshSuggestions, 250);
  });

  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Escape') {
      hideSuggestions();
    }
  });

  input.addEventListener('blur', hideSuggestions);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (suggestions[activeIndex]) {
      choose(suggestions[activeIndex]);
      return;
    }
    clearTimeout(typeTimer);
    const items = await refreshSuggestions();
    if (items.length) choose(items[0]);
  });

  clearButton.addEventListener('click', () => {
    hideSuggestions();
    clearResults();
    input.value = '';
    clearButton.hidden = true;
    input.focus();
  });

  // Recolour results when the time changes; index.html's own handlers run first
  function restyle() {
    if (curbLayer) curbLayer.setStyle(feature => ({ ...styleCurbLine(feature), renderer }));
  }
  document.getElementById('time-slider').addEventListener('input', restyle);
  document.querySelectorAll('.preset-btn').forEach(button => button.addEventListener('click', restyle));

  fetch('zones/street_index.json')
    .then(response => {
      if (!response.ok) throw new Error('Could not load zones/street_index.json');
      return response.json();
    })
    .then(index => {
      streetIndex = Object.entries(index).map(([name, boroughs]) => ({
        name, boroughs, key: normalizeStreet(name)
      }));
    })
    .catch(error => console.error(error));
})();
