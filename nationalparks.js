    const formatNumber = new Intl.NumberFormat("en-US");
    const formatShort = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
    const slider = document.getElementById("year-slider");
    const scatterRegionColors = {"Northeast ": "#7655c5","Southeast ": "#20652b","Midwest ": "#a83f3f","Intermountain ": "#dbaa48","Pacific West ": "#2e6b96","Alaska": "#48360d"};
    const mapElement = document.getElementById("map");
    const loadingMessage = document.getElementById("loading-message");
    const markers = new Map();
    let parks = [];
    let annual = new Map();
    let years = [];
    let map;
    let maxVisits = 1;
    let selectedParkId;
    let playTimer;
    let parkBarChart;

    function parseCsv(text) {
      const rows = [];
      let row = [];
      let field = "";
      let quoted = false;
      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (quoted) {
          if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
          else if (char === '"') quoted = false;
          else field += char;
        } else if (char === '"') quoted = true;
        else if (char === ",") { row.push(field); field = ""; }
        else if (char === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
        else field += char;
      }
      if (field.length || row.length) { row.push(field.replace(/\r$/, "")); rows.push(row); }
      const headers = rows.shift().map(header => header.replace(/^\uFEFF/, ""));
      return rows.filter(values => values.length > 1).map(values =>
        Object.fromEntries(headers.map((header, index) => [header, values[index] || ""]))
      );
    }

    function fail(message) {
      loadingMessage.innerHTML = message;
      loadingMessage.style.display = "block";
    }

    function formatPercent(value) {
      if (!Number.isFinite(value)) return "—";
      const rounded = Math.round(value * 10) / 10;
      return `${rounded > 0 ? "+" : ""}${rounded}%`;
    }

    function selectPark(park) {
      selectedParkId = park.park_id;
      parkBarChart?.setPark(park.park_id);
      document.getElementById("selected-name").textContent = park.park_name;
      const visits = annual.get(`${park.park_id}|${sliderYear()}`);
      document.getElementById("selected-detail").textContent = visits == null
        ? `No attendance reported for ${sliderYear()}.`
        : `${formatNumber.format(visits)} visits in ${sliderYear()} · Click another circle to explore.`;
      markers.forEach((marker, id) => marker.setStyle({ weight: id === park.park_id ? 3 : 2 }));
    }

    function sliderYear() {
      return years[Number(slider.value)];
    }

    function renderYear() {
      parkBarChart?.setHighlightedYear(sliderYear());
      const year = sliderYear();
      if (!year) return;
      const attendance = parks.map(park => ({
        park,
        visits: annual.get(`${park.park_id}|${year}`)
      })).filter(item => Number.isFinite(item.visits));
      const total = attendance.reduce((sum, item) => sum + item.visits, 0);
      const previous = parks.reduce((sum, park) => sum + (annual.get(`${park.park_id}|${year - 1}`) || 0), 0);
      const change = previous ? (total - previous) / previous * 100 : NaN;

      document.getElementById("focus-year").textContent = year;
      document.getElementById("year-subtitle").textContent = `${attendance.length} parks reporting · Annual recreation visits`;
      document.getElementById("stat-total").textContent = formatShort.format(total);
      document.getElementById("stat-change").textContent = formatPercent(change);
      document.getElementById("change-caption").textContent = previous ? "compared with previous year" : "no prior-year comparison";
      document.getElementById("total-visits").textContent = `${formatShort.format(total)} in ${year}`;
      document.getElementById("ranking-year").textContent = `${year} · top five`;
      slider.style.setProperty("--progress", `${years.length > 1 ? Number(slider.value) / (years.length - 1) * 100 : 0}%`);
      parks.forEach(park => {
        const marker = markers.get(park.park_id);
        const visits = annual.get(`${park.park_id}|${year}`);
        if (!marker) return;
        if (!Number.isFinite(visits)) {
          if (map.hasLayer(marker)) map.removeLayer(marker);
          return;
        }
        if (!map.hasLayer(marker)) marker.addTo(map);
        marker.setRadius(4 + Math.sqrt(visits / maxVisits) * 19);
        marker.setTooltipContent(`${park.park_name} · ${formatNumber.format(visits)} visits`);
      });

      document.getElementById("ranking").replaceChildren(...attendance
        .sort((a, b) => b.visits - a.visits)
        .slice(0, 5)
        .map(({ park, visits }, index) => {
          const item = document.createElement("li");
          const button = document.createElement("button");
          button.className = "ranking-item";
          button.type = "button";
          button.innerHTML = `<span class="rank-number">0${index + 1}</span><span class="rank-name"></span><span class="rank-visits">${formatShort.format(visits)}</span>`;
          button.querySelector(".rank-name").textContent = park.park_name;
          button.setAttribute("aria-label", `${index + 1}. ${park.park_name}, ${formatNumber.format(visits)} visits`);
          button.addEventListener("click", () => {
            const marker = markers.get(park.park_id);
            if (marker) { map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 6), { duration: 0.6 }); selectPark(park); }
          });
          item.append(button);
          return item;
        }));

      const selectedPark = parks.find(park => park.park_id === selectedParkId);
      if (selectedPark) selectPark(selectedPark);
    }

    async function startApp(parkRows, visitRows, npsRows) {
      parks = parkRows.map(park => ({
        ...park,
        latitude: Number(park.latitude),
        longitude: Number(park.longitude)
      })).filter(park => Number.isFinite(park.latitude) && Number.isFinite(park.longitude));
      annual = new Map(visitRows.map(row => [
        `${row.park_id}|${row.year}`,
        Number(row.recreation_visits)
      ]).filter(([, visits]) => Number.isFinite(visits)));
      years = [...new Set(visitRows.map(row => Number(row.year)).filter(Number.isFinite))].sort((a, b) => a - b);
      maxVisits = Math.max(1, ...annual.values());
      if (!parks.length || !years.length) throw new Error("The park or attendance files contain no usable rows.");

      loadingMessage.style.display = "none";
      if (!window.L) throw new Error("The interactive map library did not load. Check your internet connection and reload.");
      map = L.map(mapElement, { scrollWheelZoom: false, zoomControl: true }).setView([39.4, -98.5], 4);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19
      }).addTo(map);
      const legend = L.control({ position: "bottomleft" });
      legend.onAdd = () => {
        const element = L.DomUtil.create("div", "map-legend");
        element.innerHTML = '<div class="legend-title">Annual visits</div><div class="legend-scale"><span class="legend-bubble small"></span><span class="legend-bubble medium"></span><span class="legend-bubble large"></span><span>Fewer <span aria-hidden="true">→</span> more</span></div>';
        return element;
      };
      legend.addTo(map);
      parks.forEach(park => {
        const marker = L.circleMarker([park.latitude, park.longitude], {
          radius: 5, color: "#b6843b", weight: 2, fill: false
        }).addTo(map);
        marker.bindTooltip("", { direction: "top", offset: [0, -5] });
        marker.on("click", () => selectPark(park));
        markers.set(park.park_id, marker);
      });

      slider.min = "0";
      slider.max = String(years.length - 1);
      slider.value = String(years.length - 1);
      document.getElementById("first-year").textContent = years[0];
      document.getElementById("middle-year").textContent = years[Math.floor((years.length - 1) / 2)];
      document.getElementById("last-year").textContent = years[years.length - 1];
      slider.addEventListener("input", renderYear);
      document.getElementById("play-button").addEventListener("click", () => {
        const button = document.getElementById("play-button");
        if (playTimer) {
          clearInterval(playTimer);
          playTimer = undefined;
          button.innerHTML = '<span class="play-icon" aria-hidden="true">▶</span><span>Play timeline</span>';
          button.setAttribute("aria-label", "Play year animation");
          return;
        }
        if (Number(slider.value) >= years.length - 1) {
          slider.value = "0";
          renderYear();
        }
        button.innerHTML = '<span class="play-icon" aria-hidden="true">Ⅱ</span><span>Pause timeline</span>';
        button.setAttribute("aria-label", "Pause year animation");
        playTimer = setInterval(() => {
          if (Number(slider.value) >= years.length - 1) {
            clearInterval(playTimer);
            playTimer = undefined;
            button.innerHTML = '<span class="play-icon" aria-hidden="true">▶</span><span>Play timeline</span>';
            button.setAttribute("aria-label", "Play year animation");
            return;
          }
          slider.value = String(Number(slider.value) + 1);
          renderYear();
        }, 650);
      });
      parkBarChart = await createParkBarChart('#bar-chart', {
        parkRows, visitRows, year: sliderYear(),
        onParkChange: id => {
          const park = parks.find(park => park.park_id === id);
          if (park) selectPark(park);
        }
      });
      renderYear();
      setupScatterPlot(parkRows, npsRows, annual);
      const mostVisited = [...parks].sort((a, b) =>
        (annual.get(`${b.park_id}|${sliderYear()}`) || 0) - (annual.get(`${a.park_id}|${sliderYear()}`) || 0)
      )[0];
      if (mostVisited) selectPark(mostVisited);
    }

    function setupScatterPlot(parkRows, npsRows, annual) {
      // Match park_id -> park information.
      // Uppercase makes the comparison case-insensitive.
      const parkLookup = new Map();
      parkRows.forEach(park => {const id = park.park_id?.trim().toUpperCase();
          if (id) {parkLookup.set(id, park);}
      });

      // Find all available years in visitation_annual.csv
      const years = [...new Set(npsRows.map(d => Number(d.Year)))].filter(Number.isFinite).sort((a, b) => b - a);

      // Fill year dropdown
      const yearSelect = document.getElementById("scatter-year");
      yearSelect.innerHTML = "";
      years.forEach(year => {const option = document.createElement("option"); option.value = year; option.textContent = year; yearSelect.appendChild(option);});

      // Draw initial year
      if (years.length > 0) {drawScatterPlot(years[0], annual, npsRows, parkLookup);}

      // Redraw whenever year changes
      yearSelect.addEventListener("change", function () {
          drawScatterPlot(Number(this.value),annual,npsRows,parkLookup);
      });
    }


    function drawScatterPlot(selectedYear, annual, npsRows, parkLookup) {
      // Get all monthly records for the selected year
      const yearData = npsRows.filter(row =>Number(row.Year) === selectedYear);
         
      // Group the 12 monthly records by park
      const parkTotals = new Map();
      yearData.forEach(row => {
        const unitCode = row.UnitCode?.trim().toUpperCase();
        if (!unitCode) {return;}
              
        // First month encountered for this park
        if (!parkTotals.has(unitCode)) {parkTotals.set(unitCode, {unitCode: unitCode,region: row.Region,});}
      });

      // Join annual NPS totals to parks.csv
      const scatterData = [];
      parkTotals.forEach(visit => {
        const park = parkLookup.get(visit.unitCode);

        if (!park) {return;}
        const acres = Number(park.area_acres);
        // Get annual visitation from existing annual Map in AppStart
        const annualKey =`${visit.unitCode.toLowerCase()}|${selectedYear}`;
        const visits = annual.get(annualKey);

        if (!Number.isFinite(acres) || !Number.isFinite(visits)) {return;}

        scatterData.push({unitCode: visit.unitCode, parkName: park.park_name, region: visit.region, acres: acres,visits: visits});
      });

      renderScatterPlot(scatterData);
    }

    function renderScatterPlot(data) {
      const svg = d3.select("#scatter-chart");
      let tooltip = d3.select("body")
      .selectAll(".scatter-tooltip")
      .data([null])
      .join("div")
      .attr("class", "scatter-tooltip");

      const width = 1075;
      const height = 450;
      const margin = {top: 20,right: 25,bottom: 55,left: 80};
      const plotWidth = width - margin.left - margin.right;
      const plotHeight = height - margin.top - margin.bottom;

      // Show message if no data exists.
      svg.select("#scatter-empty-message").style("display", data.length ? "none" : null);

      if (!data.length) {
          svg.select("#scatter-points").selectAll("*").remove();
          svg.select("#scatter-grid").selectAll("*").remove();
          svg.select("#scatter-x-labels").selectAll("*").remove();
          svg.select("#scatter-y-labels").selectAll("*").remove();
          return;
      }

      // X = acreage
      const xScale = d3.scaleLinear()
          .domain([0, d3.max(data, d => d.acres)])
          .nice()
          .range([margin.left, margin.left + plotWidth]);

      // Y = total annual visits
      const yScale = d3.scaleLinear()
          .domain([0, d3.max(data, d => d.visits)])
          .nice()
          .range([margin.top + plotHeight, margin.top]);

      // X axis
      const xAxis = d3.axisBottom(xScale).ticks(7).tickFormat(d3.format("~s"));
      svg.select("#scatter-x-labels").attr("transform", `translate(0, ${margin.top + plotHeight})`).call(xAxis);

      // Y axis
      const yAxis = d3.axisLeft(yScale).ticks(6).tickFormat(d3.format("~s"));
      svg.select("#scatter-y-labels").attr("transform",`translate(${margin.left}, 0)`).call(yAxis);

      // Horizontal grid lines
      svg.select("#scatter-grid")
          .attr("transform", `translate(${margin.left}, 0)`)
          .call(d3.axisLeft(yScale).ticks(6).tickSize(-plotWidth).tickFormat(""));
      
      // Draw points
      svg.select("#scatter-points")
        .selectAll("circle")
        .data(data, d => d.unitCode)
        .join("circle")
        .attr("cx", d => xScale(d.acres))
        .attr("cy", d => yScale(d.visits))
        .attr("r", 5)
        .attr("fill", d =>scatterRegionColors[d.region] || "#777")
        .attr("opacity", 0.8)

      .on("mouseover", function(event, d) {
          // Make hovered point slightly larger
          d3.select(this).attr("r", 7).attr("opacity", 1);
          tooltip.style("visibility", "visible").html(`<strong>${d.parkName}</strong><br>Visits: ${d3.format(",")(d.visits)}`);
      })

      .on("mousemove", function(event) {tooltip.style("left", (event.pageX + 12) + "px").style("top", (event.pageY - 15) + "px");})
      .on("mouseout", function() {d3.select(this).attr("r", 5).attr("opacity", 0.8);tooltip.style("visibility", "hidden");});
    }

    Promise.all([
      fetch("./data/parks.csv").then(response => {
        if (!response.ok) throw new Error(`Could not load parks.csv (${response.status}).`);
        return response.text();
      }).then(parseCsv),
      fetch("./data/visitation_annual.csv").then(response => {
        if (!response.ok) throw new Error(`Could not load visitation_annual.csv (${response.status}).`);
        return response.text();
      }).then(parseCsv),
      fetch("./data/nps_monthly_1979_2025.csv").then(response => {
        if (!response.ok) throw new Error(`Could not load nps_monthly_1979_2025.csv (${response.status}).`);
        return response.text();
      }).then(parseCsv),
    ]).then(([parkRows, visitRows, npsRows]) => startApp(parkRows, visitRows, npsRows)).catch(error => {
      console.error("Park Pulse could not load its data:", error);
      loadingMessage.style.display = "block";
      fail(`The page couldn't load its park data. Open it through a local web server (for example, VS Code Live Server) and make sure <code>parks.csv</code>, <code>visitation_annual.csv</code>, and <code>nps_monthly_1979_2025.csv</code> are beside <code>index.html</code>. ${error.message}`);
    });
