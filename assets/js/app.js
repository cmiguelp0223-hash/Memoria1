$(document).ready(function() {
    // Estado global de la aplicación
    const appState = {
        activeMode: 'raw_meal',
        data: {
            raw_meal: null,
            cement: null,
            coal: null
        }
    };

    // --- MANEJO DE EVENTOS (Delegados al contenedor principal para que persistan) ---
    $('#mode-tabs').on('click', '.nav-link', function(e) {
        e.preventDefault();
        switchModule($(this).data('module'));
    });

    $('#app-container').on('click', '#rm-calculateBtn', () => handleRawMealCalculation());
    $('#app-container').on('input', '.simple-balance-input', () => handleSimpleCalculation());
    $('#app-container').on('click', '.add-material-btn', function() { addMaterial($(this).data('module')); });
    $('#app-container').on('click', '.remove-material-btn', function() { removeMaterial($(this).data('module')); });


    // --- LÓGICA PRINCIPAL ---

    function switchModule(newModule) {
        if (!newModule || (appState.activeMode === newModule && appState.data[newModule])) return;
        
        appState.activeMode = newModule;
        updateActiveTab(newModule);

        if (appState.data[newModule]) {
            renderModule(newModule, appState.data[newModule]);
        } else {
            loadModuleData(newModule);
        }
    }

    function loadModuleData(module) {
        $.ajax({
            url: `api/calculator.php?action=getMaterials&module=${module}`,
            method: 'GET',
            dataType: 'json',
            beforeSend: () => $('#app-container').html('<div class="d-flex justify-content-center mt-5"><div class="spinner-border" role="status"><span class="visually-hidden">Loading...</span></div></div>'),
            success: (response) => {
                if (response.error) { showError(response.error); return; }
                appState.data[module] = response.data;
                renderModule(module, response.data);
            },
            error: (jqXHR) => {
                const res = jqXHR.responseJSON || { error: 'Error de comunicación desconocido.' };
                const msg = res.error || 'Error de comunicación con el servidor.';
                showError(`Error al cargar datos para '${module}'. ${msg}`);
            }
        });
    }

    // --- LÓGICA DE CÁLCULOS ---

    function handleRawMealCalculation() {
        const params = collectRawMealParams();
        $.ajax({
            url: `api/calculator.php?action=calculateRawMeal`,
            method: 'POST',
            data: JSON.stringify(params),
            contentType: 'application/json',
            dataType: 'json',
            beforeSend: () => {
                $('#rm-calculateBtn').prop('disabled', true).html('<span class="spinner-border spinner-border-sm"></span> Calculando...');
                $('#rm-solverError').text('Optimizando... por favor espere.').removeClass('d-none');
                $('#rm-results-card').addClass('d-none');
            },
            success: (response) => {
                if (response.error) {
                    $('#rm-solverError').text(response.error);
                } else {
                    $('#rm-solverError').addClass('d-none').text('');
                    renderResults('raw_meal', response);
                }
            },
            error: (jqXHR) => {
                const res = jqXHR.responseJSON || {};
                $('#rm-solverError').text(res.error || 'Error de comunicación durante el cálculo.');
            },
            complete: () => $('#rm-calculateBtn').prop('disabled', false).text('Calcular Dosificación Óptima')
        });
    }

    function handleSimpleCalculation() {
        const module = appState.activeMode;
        if (module === 'raw_meal') return;
        
        const params = collectSimpleParams(module);
        const target = parseFloat(params.productionTarget) || 0;
        let totalRecipe = 0, totalWetFlow = 0;
        
        const materialsWithFlows = params.materials.map(mat => {
            const recipe = parseFloat(mat.recipe) || 0;
            const moisture = parseFloat(mat.moisture) || 0;
            totalRecipe += recipe;
            const dryFlow = target * (recipe / 100);
            const wetFlow = (1 - moisture / 100 > 0) ? dryFlow / (1 - moisture / 100) : 0;
            totalWetFlow += wetFlow;
            return { ...mat, flow: wetFlow };
        });

        const totalWater = totalWetFlow - target;
        const avgMoisture = totalWetFlow > 0 ? (totalWater / totalWetFlow) * 100 : 0;

        renderResults(module, {
            totalRecipe, totalWetFlow, totalDryFlow: target, avgMoisture, materialsWithFlows
        });
    }

    // --- RECOLECCIÓN DE DATOS DE FORMULARIOS ---

    function collectRawMealParams() {
        const materials = [];
        $('#rm-inputTable thead th').slice(1).each(function() {
            const headerInput = $(this).find('input');
            materials.push({
                id: headerInput.data('id'),
                name: headerInput.val()
            });
        });

        $('#rm-inputTable tbody tr').each(function() {
            const prop = $(this).find('input, checkbox').first().data('type');
            $(this).find('td').each(function(colIndex) {
                const input = $(this).find('input');
                if (materials[colIndex]) {
                    materials[colIndex][prop] = input.is(':checkbox') ? (input.is(':checked') ? 1 : 0) : input.val();
                }
            });
        });

        return {
            caloricConsumption: $('#rm-caloric-consumption').val(), fuelCaloricValue: $('#fuel-caloric-value').val(), fuelAshPercent: $('#fuel-ash-percent').val(),
            qualityRanges: { fsc_min: $('#rm-fsc-min').val(), fsc_max: $('#rm-fsc-max').val(), ms_min: $('#rm-ms-min').val(), ms_max: $('#rm-ms-max').val(), mf_min: $('#rm-mf-min').val(), mf_max: $('#rm-mf-max').val() },
            ashComposition: { SiO2: $('#ash-sio2').val(), Al2O3: $('#ash-al2o3').val(), Fe2O3: $('#ash-fe2o3').val(), CaO: $('#ash-cao').val(), MgO: $('#ash-mgo').val(), Na2O: $('#ash-na2o').val(), K2O: $('#ash-k2o').val(), SO3: $('#ash-so3').val() },
            materials: materials
        };
    }

    function collectSimpleParams(module) {
         const materials = [];
         $(`#${module}-controls-container tbody tr`).each(function() {
             materials.push({
                 id: $(this).data('id'),
                 name: $(this).find('[data-type="name"]').val(),
                 recipe: $(this).find('[data-type="recipe"]').val(),
                 moisture: $(this).find('[data-type="moisture"]').val(),
             });
         });
         return {
             productionTarget: $(`#${module}-productionTarget`).val(),
             materials: materials
         };
    }

    // --- FUNCIONES DE RENDERIZADO (DIBUJO DE LA INTERFAZ) ---

    function updateActiveTab(activeModule) {
        $('#mode-tabs .nav-link').each(function() {
            $(this).toggleClass('active', $(this).data('module') === activeModule);
        });
    }

    function renderModule(module, data) {
        const diagramHTML = renderDiagram(module, data, true);
        const controlsHTML = module === 'raw_meal' ? renderRawMealControls(data) : renderSimpleControls(module, data);
        $('#app-container').html(diagramHTML + controlsHTML);
        if (module !== 'raw_meal') {
            handleSimpleCalculation();
        }
    }
    
    function renderDiagram(module, materials, isInitial = false) {
        const titleMap = { 'raw_meal': 'Harina Cruda', 'cement': 'Cemento', 'coal': 'Carbón' };
        let diagramHTML = `<div class="card mb-4"><div class="card-header text-center"><h3>Diagrama de Proceso - ${titleMap[module]}</h3></div><div class="card-body position-relative" style="min-height: 350px;"><div id="diagram-container" class="d-flex justify-content-center align-items-end gap-3 position-relative" style="z-index: 10;">`;
        
        const siloColors = ['#0d6efd', '#dc3545', '#198754', '#ffc107', '#6f42c1', '#fd7e14', '#20c997', '#6610f2'];
        (materials || []).forEach((mat, i) => {
             const recipePercentHTML = !isInitial && mat.recipePercentage > 0 ? `<div class="recipe-percent">${parseFloat(mat.recipePercentage).toFixed(2)}%</div>` : '';
             const flow = isInitial ? 0 : (mat.flow || 0);
             diagramHTML += `<div class="silo-container"><div class="silo-label">${mat.name}</div>${recipePercentHTML}<svg viewBox="0 0 100 150" class="silo-svg"><path d="M10 20 H90 V130 H10 Z" fill="${siloColors[i % siloColors.length]}" stroke="#000" stroke-width="2"/><path d="M10 20 Q50 0 90 20" fill="${siloColors[i % siloColors.length]}" stroke="#000" stroke-width="2"/><path d="M10 130 L40 150 H60 L90 130 Z" fill="#6c757d" stroke="#343a40" stroke-width="2"/></svg><div class="feeder"></div><div class="flow-label">${parseFloat(flow).toFixed(2)} t/h</div><div class="flow-line"></div></div>`;
        });
        diagramHTML += `</div><div class="conveyor-belt"></div></div></div>`;
        return diagramHTML;
    }

    function renderRawMealControls(materials) {
        const headers = ['Usar', 'SiO₂', 'Al₂O₃', 'Fe₂O₃', 'CaO', 'MgO', 'Na₂O', 'K₂O', 'SO₃', 'LOI', 'Costo ($/t)', 'Flete ($/t)', 'Humedad (%)'];
        const props = ['use', 'sio2', 'al2o3', 'fe2o3', 'cao', 'mgo', 'na2o', 'k2o', 'so3', 'loi', 'cost', 'freight', 'moisture'];
        
        let headerRow = materials.map(mat => `<th class="text-center" style="min-width: 120px;"><input type="text" value="${mat.name}" data-type="name" data-id="${mat.id}" class="form-control form-control-sm text-center fw-bold"></th>`).join('');
        
        let bodyRows = props.map((prop, rowIndex) => {
            let cells = materials.map((mat) => {
                const value = mat[prop] !== null ? mat[prop] : '';
                if (prop === 'use') {
                    return `<td class="text-center align-middle"><input type="checkbox" data-type="use" data-id="${mat.id}" ${parseInt(value) ? 'checked' : ''} class="form-check-input"></td>`;
                }
                return `<td><input type="number" step="0.01" value="${value}" data-type="${prop}" data-id="${mat.id}" class="form-control form-control-sm"></td>`;
            }).join('');
            return `<tr><th class="text-end small align-middle p-2">${headers[rowIndex]}</th>${cells}</tr>`;
        }).join('');

        return `<div class="card"><div class="card-body"><h2 class="card-title border-bottom pb-3 mb-4">1. Datos de Entrada y Parámetros</h2><div class="row g-3 mb-4"><div class="col-lg-4"><div class="p-3 bg-light rounded h-100"><h5>Parámetros de Proceso</h5><label class="form-label">Consumo Calórico (kcal/kg ck)</label><input type="number" id="rm-caloric-consumption" value="722.5" class="form-control mb-2"><h6>Restricciones de Calidad (Harina)</h6><div class="row g-2"><div class="col-6"><label class="form-label small">FSC Min</label><input type="number" id="rm-fsc-min" value="101" class="form-control"></div><div class="col-6"><label class="form-label small">FSC Max</label><input type="number" id="rm-fsc-max" value="102.5" class="form-control"></div><div class="col-6"><label class="form-label small">MS Min</label><input type="number" id="rm-ms-min" value="2.4" class="form-control"></div><div class="col-6"><label class="form-label small">MS Max</label><input type="number" id="rm-ms-max" value="2.55" class="form-control"></div><div class="col-6"><label class="form-label small">MF Min</label><input type="number" id="rm-mf-min" value="1.5" class="form-control"></div><div class="col-6"><label class="form-label small">MF Max</label><input type="number" id="rm-mf-max" value="1.6" class="form-control"></div></div></div></div><div class="col-lg-4"><div class="p-3 bg-light rounded h-100"><h5>Combustible (Carbón)</h5><label class="form-label">Poder Calorífico (kcal/kg)</label><input type="number" id="fuel-caloric-value" value="6631.6" class="form-control mb-2"><label class="form-label">% Cenizas</label><input type="number" id="fuel-ash-percent" value="10.688" class="form-control"></div></div><div class="col-lg-4"><div class="p-3 bg-light rounded h-100"><h5>Composición Cenizas (%)</h5><div class="row g-2"><div class="col-6"><label class="form-label small">SiO₂</label><input type="number" id="ash-sio2" value="45.5" class="form-control"></div><div class="col-6"><label class="form-label small">Al₂O₃</label><input type="number" id="ash-al2o3" value="24.8" class="form-control"></div><div class="col-6"><label class="form-label small">Fe₂O₃</label><input type="number" id="ash-fe2o3" value="7.5" class="form-control"></div><div class="col-6"><label class="form-label small">CaO</label><input type="number" id="ash-cao" value="14.5" class="form-control"></div><div class="col-6"><label class="form-label small">MgO</label><input type="number" id="ash-mgo" value="1.2" class="form-control"></div><div class="col-6"><label class="form-label small">Na₂O</label><input type="number" id="ash-na2o" value="0.5" class="form-control"></div><div class="col-6"><label class="form-label small">K₂O</label><input type="number" id="ash-k2o" value="1.5" class="form-control"></div><div class="col-6"><label class="form-label small">SO₃</label><input type="number" id="ash-so3" value="3.5" class="form-control"></div></div></div></div></div><h5>Composición Materias Primas (Base Seca)</h5><div class="table-responsive"><table class="table table-bordered table-sm small" id="rm-inputTable"><thead><tr class="table-light"><th class="text-end">Propiedad</th>${headerRow}</tr></thead><tbody>${bodyRows}</tbody></table></div><div id="rm-solverError" class="solver-error mt-2 text-danger fw-bold text-center d-none"></div><div class="mt-4 text-center"><button id="rm-calculateBtn" class="btn btn-primary btn-lg btn-calculate">Calcular Dosificación Óptima</button></div></div></div><div class="card mt-4 d-none" id="rm-results-card"><div class="card-body" id="rm-results-container"></div></div>`;
    }

    function renderSimpleControls(module, data) {
        const productionTarget = data.length > 0 ? (data[0].productionTarget || (module === 'cement' ? 150 : 20)) : 100;
        let rowsHTML = data.map(mat => `<tr data-id="${mat.id}"><td><input type="text" class="form-control simple-balance-input" data-type="name" value="${mat.name}"></td><td><input type="number" class="form-control simple-balance-input" data-type="recipe" value="${mat.recipe}"></td><td><input type="number" class="form-control simple-balance-input" data-type="moisture" value="${mat.moisture}"></td></tr>`).join('');
        return `<div class="row" id="${module}-controls-container"><div class="col-lg-7"><div class="card"><div class="card-body"><h5 class="card-title">Parámetros y Receta</h5><div class="mb-3"><label class="form-label">Producción Objetivo (Base Seca) (t/h)</label><input type="number" id="${module}-productionTarget" value="${productionTarget}" class="form-control simple-balance-input" data-type="productionTarget"></div><table class="table"><thead><tr><th>Material</th><th>Receta (%)</th><th>Humedad (%)</th></tr></thead><tbody>${rowsHTML}</tbody></table><button class="btn btn-primary add-material-btn" data-module="${module}">+</button> <button class="btn btn-danger remove-material-btn" data-module="${module}">-</button></div></div></div><div class="col-lg-5"><div class="card"><div class="card-header">Resultados del Balance</div><div class="card-body" id="${module}-results-container"></div></div></div></div>`;
    }

    function renderResults(module, results) {
        const newMaterials = results.materialsWithFlows;
        appState.data[module] = module === 'raw_meal'
            ? appState.data[module].map(origMat => ({ ...origMat, ...(newMaterials.find(nm => nm.id == origMat.id) || {}) }))
            : newMaterials;

        const diagramHTML = renderDiagram(module, appState.data[module], false);
        $('#app-container > .card:first-child').replaceWith(diagramHTML);
        
        if (module === 'raw_meal') {
            const res = results;
            let recipeHTML = Object.entries(res.recipe).map(([name, percent]) => `<div class="d-flex justify-content-between"><span>${name}:</span> <strong>${parseFloat(percent).toFixed(2)} %</strong></div>`).join('');
            let massBalanceHTML = res.massBalance.map(item => `<tr><td>${item.name}</td><td>${item.dryTon.toFixed(4)}</td><td>${item.wetTon.toFixed(4)}</td></tr>`).join('');
            let clinkerCompHTML = Object.entries(res.clinkerComposition).map(([name, percent]) => `<div class="d-flex justify-content-between small"><span>${name}:</span> <strong>${parseFloat(percent).toFixed(3)} %</strong></div>`).join('');
            
            const hq = res.harinaQuality;
            let harinaQualityHTML = `<div class="d-flex justify-content-between"><span>FSC Harina:</span><strong class="text-primary">${hq.fsc.toFixed(2)}</strong></div>` + `<div class="d-flex justify-content-between"><span>MS Harina:</span><strong class="text-primary">${hq.ms.toFixed(2)}</strong></div>` + `<div class="d-flex justify-content-between"><span>MF Harina:</span><strong class="text-primary">${hq.mf.toFixed(2)}</strong></div>`;

            const cq = res.clinkerQuality;
            let clinkerQualityHTML = `<div class="d-flex justify-content-between"><span>FSC Final:</span><strong>${cq.fsc.toFixed(2)}</strong></div>` + `<div class="d-flex justify-content-between"><span>MS Final:</span><strong>${cq.ms.toFixed(2)}</strong></div>` + `<div class="d-flex justify-content-between"><span>MF Final:</span><strong>${cq.mf.toFixed(2)}</strong></div><hr>` + `<div class="d-flex justify-content-between small"><span>C₃S:</span><strong>${cq.c3s.toFixed(2)} %</strong></div>` + `<div class="d-flex justify-content-between small"><span>C₂S:</span><strong>${cq.c2s.toFixed(2)} %</strong></div>` + `<div class="d-flex justify-content-between small"><span>C₃A:</span><strong>${cq.c3a.toFixed(2)} %</strong></div>` + `<div class="d-flex justify-content-between small"><span>C₄AF:</span><strong>${cq.c4af.toFixed(2)} %</strong></div>`;

            const resultsHTML = `<h2 class="card-title border-bottom pb-3 mb-4">2. Resultados de la Optimización</h2><div class="row g-4"><div class="col-lg-6"><div class="mb-4"><h5>Dosificación y Costo</h5><div class="p-3 bg-light rounded mb-3"><h6 class="text-primary">Porcentajes Secos (%)</h6>${recipeHTML}</div><div class="p-3 bg-success-light rounded text-success"><h6 class="text-success">Costo por Tonelada de Clínker</h6><div class="fs-4 fw-bold">$ ${res.cost.toFixed(2)} / ton ck</div></div></div></div><div class="col-lg-6"><h5>Dosificación Húmeda (Real)</h5><div class="table-responsive" style="max-height: 250px;"><table class="table table-sm table-bordered"><thead><tr class="table-light"><th>Material</th><th>Ton Secas/ton ck</th><th>Ton Húmedas/ton ck</th></tr></thead><tbody>${massBalanceHTML}</tbody></table></div></div></div><div class="mt-4 border-top pt-4"> <h3 class="mb-3">Calidad de Harina y Clínker</h3><div class="row g-4"><div class="col-lg-4"><h5>Módulos (Harina Cruda)</h5><div class="p-3 bg-light rounded">${harinaQualityHTML}</div></div><div class="col-lg-4"><h5>Módulos y Fases (Clinker)</h5><div class="p-3 bg-light rounded">${clinkerQualityHTML}</div></div><div class="col-lg-4"><h5>Análisis Químico Clínker (%)</h5><div class="p-3 bg-light rounded">${clinkerCompHTML}</div></div></div></div>`;
            $('#rm-results-container').html(resultsHTML);
            $('#rm-results-card').removeClass('d-none');

        } else {
             const res = results;
             const resultsHTML = `<ul class="list-group list-group-flush"><li class="list-group-item d-flex justify-content-between align-items-center">Suma Receta: <strong class="${Math.abs(res.totalRecipe - 100) > 0.01 ? 'text-danger' : ''}">${res.totalRecipe.toFixed(1)} %</strong></li><li class="list-group-item d-flex justify-content-between align-items-center">Flujo Total Húmedo: <strong class="text-primary">${res.totalWetFlow.toFixed(2)} t/h</strong></li><li class="list-group-item d-flex justify-content-between align-items-center">Flujo Total Seco: <strong>${res.totalDryFlow.toFixed(2)} t/h</strong></li><li class="list-group-item d-flex justify-content-between align-items-center">Humedad Promedio: <strong>${res.avgMoisture.toFixed(2)} %</strong></li></ul>`;
            $(`#${module}-results-container`).html(resultsHTML);
        }
    }
    
    function addMaterial(module) {
        if (module === 'raw_meal' || !appState.data[module]) return;
        const newMat = {id: 'new_' + Date.now(), name: 'Nuevo', recipe: 0, moisture: 0 };
        appState.data[module].push(newMat);
        renderModule(module, appState.data[module]);
    }
    
    function removeMaterial(module) {
        if (module === 'raw_meal' || !appState.data[module] || appState.data[module].length <= 1) return;
        appState.data[module].pop();
        renderModule(module, appState.data[module]);
    }

    function showError(message) {
        $('#app-container').html(`<div class="alert alert-danger">${message}</div>`);
    }

    // Carga inicial
    switchModule(appState.activeMode);
});