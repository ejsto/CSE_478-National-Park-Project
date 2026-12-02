    const formatNumber = new Intl.NumberFormat("en-US");
    const formatShort = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
    const slider = document.getElementById("year-slider");
    const heatmapYearSelect = document.getElementById("heatmap-year");
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const heatColors = ["#f1efe6", "#d8e2d2", "#a9c5a5", "#6f9c79", "#315f49"];
    const scatterRegionColors = {"Northeast ": "#7655c5","Southeast ": "#20652b","Midwest ": "#a83f3f","Intermountain ": "#dbaa48","Pacific West ": "#2e6b96","Alaska": "#48360d"};
    const chartParkCheckboxes = new Map();
    const chartParkRows = new Map();
    const selectedChartParkIds = new Set();
    const mapElement = document.getElementById("map");
    const loadingMessage = document.getElementById("loading-message");
    const markers = new Map();
    let parks = [];
    let annual = new Map();
    let monthly = new Map();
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

    function selectPark(park, includeInChart = true) {
      selectedParkId = park.park_id;
      parkBarChart?.setPark(park.park_id);
      document.getElementById("selected-name").textContent = park.park_name;
      const visits = annual.get(`${park.park_id}|${sliderYear()}`);
      document.getElementById("selected-detail").textContent = visits == null
        ? `No attendance reported for ${sliderYear()}.`
        : `${formatNumber.format(visits)} visits in ${sliderYear()} · Click another circle to explore.`;
      markers.forEach((marker, id) => marker.setStyle({ weight: id === park.park_id ? 3 : 2 }));
      if (includeInChart && !selectedChartParkIds.has(park.park_id)) {
        selectedChartParkIds.add(park.park_id);
        const checkbox = chartParkCheckboxes.get(park.park_id);
        if (checkbox) checkbox.checked = true;
        updateChartSelectionLabel();
        renderAttendanceChart();
      }
    }

    function sliderYear() {
      return years[Number(slider.value)];
    }

    function svgElement(tagName, attributes, text) {
      const element = document.createElementNS("http://www.w3.org/2000/svg", tagName);
      Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
      if (text) element.textContent = text;
      return element;
    }

    function parkChartColor(parkId) {
      const index = parks.findIndex(park => park.park_id === parkId);
      return `hsl(${(index * 137.508 + 145) % 360} 45% 36%)`;
    }

    function updateChartSelectionLabel() {
      const count = selectedChartParkIds.size;
      document.getElementById("chart-park-count").textContent =
        `${count} park${count === 1 ? "" : "s"} selected`;
    }

    function renderParkPicker() {
      const options = document.getElementById("chart-park-options");
      chartParkCheckboxes.clear();
      chartParkRows.clear();
      options.replaceChildren(...parks.slice().sort((a, b) => a.park_name.localeCompare(b.park_name)).map(park => {
        const label = document.createElement("label");
        label.className = "park-option";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = selectedChartParkIds.has(park.park_id);
        checkbox.addEventListener("change", () => {
          if (checkbox.checked) selectedChartParkIds.add(park.park_id);
          else selectedChartParkIds.delete(park.park_id);
          updateChartSelectionLabel();
          renderAttendanceChart();
        });
        const name = document.createElement("span");
        name.textContent = park.park_name;
        label.append(checkbox, name);
        chartParkCheckboxes.set(park.park_id, checkbox);
        chartParkRows.set(park.park_id, label);
        return label;
      }));
      updateChartSelectionLabel();
      document.getElementById("chart-park-search").addEventListener("input", event => {
        const query = event.target.value.trim().toLocaleLowerCase();
        parks.forEach(park => {
          chartParkRows.get(park.park_id).hidden = !park.park_name.toLocaleLowerCase().includes(query);
        });
      });
    }

    function renderAttendanceChart() {
      if (!years.length) return;
      const chartWidth = 900;
      const chartHeight = 290;
      const margin = { top: 20, right: 20, bottom: 40, left: 70 };
      const plotWidth = chartWidth - margin.left - margin.right;
      const plotHeight = chartHeight - margin.top - margin.bottom;
      const selectedParks = parks.filter(park => selectedChartParkIds.has(park.park_id));
      const values = selectedParks.flatMap(park => years.map(year => annual.get(`${park.park_id}|${year}`)).filter(Number.isFinite));
      const maximum = Math.max(1, ...values);
      const roughStep = maximum / 4;
      const magnitude = 10 ** Math.floor(Math.log10(roughStep));
      const normalizedStep = roughStep / magnitude;
      const stepFactor = normalizedStep <= 1 ? 1 : normalizedStep <= 2 ? 2 : normalizedStep <= 2.5 ? 2.5 : normalizedStep <= 5 ? 5 : 10;
      const yMaximum = stepFactor * magnitude * 4;
      const x = index => margin.left + (index / Math.max(1, years.length - 1)) * plotWidth;
      const y = value => margin.top + (1 - value / yMaximum) * plotHeight;
      const grid = document.getElementById("chart-grid");
      const xLabels = document.getElementById("chart-x-labels");
      const yLabels = document.getElementById("chart-y-labels");
      const linesGroup = document.getElementById("chart-lines");
      const pointsGroup = document.getElementById("chart-points");
      const legend = document.getElementById("chart-legend");
      grid.replaceChildren();
      xLabels.replaceChildren();
      yLabels.replaceChildren();
      linesGroup.replaceChildren();
      pointsGroup.replaceChildren();
      legend.replaceChildren();

      for (let tick = 0; tick <= 4; tick++) {
        const value = yMaximum * tick / 4;
        const position = y(value);
        grid.append(svgElement("line", {
          x1: margin.left, x2: chartWidth - margin.right, y1: position, y2: position,
          class: "chart-gridline"
        }));
        yLabels.append(svgElement("text", {
          x: margin.left - 10, y: position + 3, "text-anchor": "end", class: "chart-axis-label"
        }, formatShort.format(value)));
      }

      const tickIndexes = [...new Set([0, Math.round((years.length - 1) * .25), Math.round((years.length - 1) * .5), Math.round((years.length - 1) * .75), years.length - 1])];
      tickIndexes.forEach(index => {
        xLabels.append(svgElement("text", {
          x: x(index), y: chartHeight - 10, "text-anchor": "middle", class: "chart-axis-label"
        }, years[index]));
      });

      const selectedIndex = Number(slider.value);
      const selectedX = x(selectedIndex);
      const guide = document.getElementById("chart-selected-year");
      guide.setAttribute("x1", selectedX);
      guide.setAttribute("x2", selectedX);
      guide.setAttribute("y1", margin.top);
      guide.setAttribute("y2", margin.top + plotHeight);
      document.getElementById("trend-summary").textContent =
        `${sliderYear()} · ${selectedParks.length} park${selectedParks.length === 1 ? "" : "s"} shown`;
      document.getElementById("chart-empty-message").style.display = selectedParks.length ? "none" : "block";

      selectedParks.forEach(park => {
        const color = parkChartColor(park.park_id);
        let pathData = "";
        let connected = false;
        const parkValues = years.map(year => annual.get(`${park.park_id}|${year}`));
        parkValues.forEach((visits, index) => {
          if (!Number.isFinite(visits)) {
            connected = false;
            return;
          }
          pathData += `${connected ? "L" : "M"}${x(index)},${y(visits)} `;
          connected = true;
        });
        linesGroup.append(svgElement("path", {
          d: pathData.trim(), class: "chart-park-line", stroke: color
        }));

        const currentVisits = parkValues[selectedIndex];
        if (Number.isFinite(currentVisits)) {
          const point = svgElement("circle", {
            cx: selectedX, cy: y(currentVisits), r: 5, fill: color,
            class: "chart-current-point", tabindex: "0", role: "button",
            "aria-label": `${park.park_name}: ${formatNumber.format(currentVisits)} visits in ${sliderYear()}. Select park.`
          });
          point.append(svgElement("title", {}, `${park.park_name}: ${formatNumber.format(currentVisits)} visits in ${sliderYear()}`));
          point.addEventListener("click", () => selectPark(park, false));
          point.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              selectPark(park, false);
            }
          });
          pointsGroup.append(point);
        }

        const legendItem = document.createElement("span");
        legendItem.className = "chart-legend-item";
        const lineSwatch = document.createElement("span");
        lineSwatch.className = "chart-legend-line";
        lineSwatch.style.backgroundColor = color;
        const parkName = document.createElement("span");
        parkName.textContent = park.park_name;
        const removeButton = document.createElement("button");
        removeButton.className = "chart-legend-remove";
        removeButton.type = "button";
        removeButton.textContent = "×";
        removeButton.setAttribute("aria-label", `Remove ${park.park_name} from chart`);
        removeButton.addEventListener("click", () => {
          selectedChartParkIds.delete(park.park_id);
          chartParkCheckboxes.get(park.park_id).checked = false;
          updateChartSelectionLabel();
          renderAttendanceChart();
        });
        legendItem.append(lineSwatch, parkName, removeButton);
        legend.append(legendItem);
      });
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
      renderAttendanceChart();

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
      if (selectedPark) selectPark(selectedPark, false);
    }

    function renderHeatmap() {
      const year = Number(heatmapYearSelect.value);
      if (!Number.isFinite(year)) return;
      const values = [];
      parks.forEach(park => {
        for (let month = 1; month <= 12; month++) {
          const visits = monthly.get(`${park.park_id}|${year}|${month}`);
          if (Number.isFinite(visits)) values.push(visits);
        }
      });
      const maximum = Math.max(1, ...values);
      const logMaximum = Math.log1p(maximum);
      let reportedCells = 0;

      const rows = parks.slice().sort((a, b) => a.park_name.localeCompare(b.park_name)).map(park => {
        const row = document.createElement("tr");
        const name = document.createElement("th");
        name.className = "park-column";
        name.scope = "row";
        name.textContent = park.park_name;
        row.append(name);
        let total = 0;
        let parkMonthsReported = 0;

        for (let month = 1; month <= 12; month++) {
          const cell = document.createElement("td");
          cell.className = "heatmap-cell";
          const visits = monthly.get(`${park.park_id}|${year}|${month}`);
          if (Number.isFinite(visits)) {
            reportedCells++;
            parkMonthsReported++;
            total += visits;
            const level = Math.min(heatColors.length - 1, Math.floor(
              Math.log1p(visits) / logMaximum * heatColors.length
            ));
            cell.style.backgroundColor = heatColors[level];
            cell.title = `${park.park_name} · ${monthNames[month - 1]} ${year}: ${formatNumber.format(visits)} visits`;
            cell.setAttribute("aria-label", cell.title);
            const accessibleValue = document.createElement("span");
            accessibleValue.className = "sr-only";
            accessibleValue.textContent = `${formatNumber.format(visits)} visits`;
            cell.append(accessibleValue);
          } else {
            cell.classList.add("no-data");
            cell.textContent = "—";
            cell.title = `No ${monthNames[month - 1]} ${year} report for ${park.park_name}`;
          }
          row.append(cell);
        }

        const totalCell = document.createElement("td");
        totalCell.className = "total-column";
        totalCell.textContent = parkMonthsReported ? formatShort.format(total) : "—";
        totalCell.title = `${formatNumber.format(total)} reported visits in ${year}`;
        row.append(totalCell);
        return row;
      });
      document.getElementById("heatmap-body").replaceChildren(...rows);
      document.getElementById("heatmap-summary").textContent =
        `${year} · ${formatNumber.format(reportedCells)} park-months reported · darker means more visits`;
    }

    async function startApp(parkRows, visitRows, monthlyRows, npsRows) {
      parks = parkRows.map(park => ({
        ...park,
        latitude: Number(park.latitude),
        longitude: Number(park.longitude)
      })).filter(park => Number.isFinite(park.latitude) && Number.isFinite(park.longitude));
      annual = new Map(visitRows.map(row => [
        `${row.park_id}|${row.year}`,
        Number(row.recreation_visits)
      ]).filter(([, visits]) => Number.isFinite(visits)));
      monthly = new Map(monthlyRows.map(row => [
        `${row.park_id}|${row.year}|${row.month}`,
        Number(row.recreation_visits)
      ]).filter(([, visits]) => Number.isFinite(visits)));
      years = [...new Set(visitRows.map(row => Number(row.year)).filter(Number.isFinite))].sort((a, b) => a - b);
      const heatmapYears = [...new Set(monthlyRows.map(row => Number(row.year)).filter(Number.isFinite))].sort((a, b) => a - b);
      maxVisits = Math.max(1, ...annual.values());
      if (!parks.length || !years.length || !heatmapYears.length) throw new Error("The park or attendance files contain no usable rows.");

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
      selectedChartParkIds.clear();
      parks.slice().sort((a, b) =>
        (annual.get(`${b.park_id}|${sliderYear()}`) || 0) - (annual.get(`${a.park_id}|${sliderYear()}`) || 0)
      ).slice(0, 3).forEach(park => selectedChartParkIds.add(park.park_id));
      renderParkPicker();
      document.getElementById("first-year").textContent = years[0];
      document.getElementById("middle-year").textContent = years[Math.floor((years.length - 1) / 2)];
      document.getElementById("last-year").textContent = years[years.length - 1];
      slider.addEventListener("input", renderYear);
      heatmapYearSelect.replaceChildren(...heatmapYears.map(year => {
        const option = document.createElement("option");
        option.value = String(year);
        option.textContent = year;
        return option;
      }));
      heatmapYearSelect.value = String(heatmapYears[heatmapYears.length - 1]);
      heatmapYearSelect.addEventListener("change", renderHeatmap);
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
      renderHeatmap();
      setupScatterPlot(parkRows, npsRows);
      const mostVisited = [...parks].sort((a, b) =>
        (annual.get(`${b.park_id}|${sliderYear()}`) || 0) - (annual.get(`${a.park_id}|${sliderYear()}`) || 0)
      )[0];
      if (mostVisited) selectPark(mostVisited);
    }

    function setupScatterPlot(parkRows, npsRows) {

    // Match park_id -> park information.
    // Uppercase makes the comparison case-insensitive.
    const parkLookup = new Map();

    parkRows.forEach(park => {
        const id = park.park_id?.trim().toUpperCase();

        if (id) {
            parkLookup.set(id, park);
        }
    });


    // Find all available years in visitation_annual.csv
    const years = [...new Set(
        npsRows.map(d => Number(d.Year))
    )]
    .filter(Number.isFinite)
    .sort((a, b) => b - a);


    // Fill year dropdown
    const yearSelect = document.getElementById("scatter-year");

    yearSelect.innerHTML = "";

    years.forEach(year => {
        const option = document.createElement("option");

        option.value = year;
        option.textContent = year;

        yearSelect.appendChild(option);
    });


    // Draw initial year
    if (years.length > 0) {
        drawScatterPlot(years[0], parkRows, npsRows, parkLookup);
    }

    // Redraw whenever year changes
    yearSelect.addEventListener("change", function () {

        drawScatterPlot(
            Number(this.value),
            parkRows,
            npsRows,
            parkLookup
        );

    });
}
    function drawScatterPlot(selectedYear, parkRows, npsRows, parkLookup) {
      console.log("selectedYear:", selectedYear);
console.log("selectedYear type:", typeof selectedYear);

console.log("First visit row:", npsRows[0]);
console.log("Year value:", npsRows[0]?.Year);
console.log("Year type:", typeof npsRows[0]?.Year);

       // Get all monthly records for the selected year
    const yearData = npsRows.filter(row =>
        Number(row.Year) === selectedYear
    );

    console.log("Selected year:", selectedYear);
    console.log("Monthly rows for year:", yearData);


    // Group the 12 monthly records by park
    const parkTotals = new Map();

    yearData.forEach(row => {

        const unitCode = row.UnitCode?.trim().toUpperCase();

        if (!unitCode) {
            return;
        }

        const recreationVisits =
            Number(row.RecreationVisits) || 0;

        const nonRecreationVisits =
            Number(row.NonRecreationVisits) || 0;

        const visits =
            recreationVisits + nonRecreationVisits;


        // First month encountered for this park
        if (!parkTotals.has(unitCode)) {
            parkTotals.set(unitCode, {
                unitCode: unitCode,
                region: row.Region,
                visits: 0
            });
        }

        // Add this month's visits to the park's annual total
        parkTotals.get(unitCode).visits += visits;
    });


    console.log("Annual totals by park:", parkTotals);


    // Join annual NPS totals to parks.csv
    const scatterData = [];

    parkTotals.forEach(visit => {

        const park = parkLookup.get(visit.unitCode);

        if (!park) {
            console.log("No matching park:", visit.unitCode);
            return;
        }

        const acres = Number(park.area_acres);

        if (!Number.isFinite(acres)) {
            return;
        }

        scatterData.push({
            unitCode: visit.unitCode,
            region: visit.region,
            acres: acres,
            visits: visit.visits
        });
    });


    console.log("Final scatter data:", scatterData);
    console.log("NPS columns:", Object.keys(npsRows[0]));
    console.log("Park columns:", Object.keys(parkRows[0]));

    renderScatterPlot(scatterData, selectedYear);
}

    function renderScatterPlot(data, selectedYear) {

    const svg = d3.select("#scatter-chart");

    const width = 900;
    const height = 290;

    const margin = {
        top: 20,
        right: 25,
        bottom: 55,
        left: 80
    };

    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;

    // Show message if no data exists.
    svg.select("#scatter-empty-message")
        .style("display", data.length ? "none" : null);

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

    const xAxis = d3.axisBottom(xScale)
        .ticks(7)
        .tickFormat(d3.format("~s"));

    const yAxis = d3.axisLeft(yScale)
        .ticks(6)
        .tickFormat(d3.format("~s"));

    // X axis
    svg.select("#scatter-x-labels")
        .attr(
            "transform",
            `translate(0, ${margin.top + plotHeight})`
        )
        .call(xAxis);

    // Y axis
    svg.select("#scatter-y-labels")
        .attr(
            "transform",
            `translate(${margin.left}, 0)`
        )
        .call(yAxis);

    // Horizontal grid lines
    svg.select("#scatter-grid")
        .attr("transform", `translate(${margin.left}, 0)`)
        .call(
            d3.axisLeft(yScale)
                .ticks(6)
                .tickSize(-plotWidth)
                .tickFormat("")
        );
    
    console.log(
    "Regions in scatter data:",
    [...new Set(data.map(d => d.region))]
);

console.log("Color map:", scatterRegionColors);
    // Draw points
    svg.select("#scatter-points")
        .selectAll("circle")
        .data(data, d => d.unitCode)
        .join("circle")
        .attr("cx", d => xScale(d.acres))
        .attr("cy", d => yScale(d.visits))
        .attr("r", 5)
        .attr("fill", d =>
            scatterRegionColors[d.region] || "#777"
        )
        .attr("opacity", 0.8);

    // Summary
    svg.select("#scatter-summary")
        .text(
            `${selectedYear} annual recreation and non-recreation visits`
        );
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
      fetch("./data/visitation_monthly.csv").then(response => {
        if (!response.ok) throw new Error(`Could not load visitation_monthly.csv (${response.status}).`);
        return response.text();
      }).then(parseCsv),
      fetch("./data/nps_monthly_1979_2025.csv").then(response => {
        if (!response.ok) throw new Error(`Could not load nps_monthly_1979_2025.csv (${response.status}).`);
        return response.text();
      }).then(parseCsv),
    ]).then(([parkRows, visitRows, monthlyRows, npsRows]) => startApp(parkRows, visitRows, monthlyRows, npsRows)).catch(error => {
      console.error("Park Pulse could not load its data:", error);
      loadingMessage.style.display = "block";
      fail(`The page couldn't load its park data. Open it through a local web server (for example, VS Code Live Server) and make sure <code>parks.csv</code>, <code>visitation_annual.csv</code>, and <code>visitation_monthly.csv</code> are beside <code>index.html</code>. ${error.message}`);
    });
