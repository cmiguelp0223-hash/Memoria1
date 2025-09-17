<?php
class CalculatorModel {
    private $db;

    public function __construct() {
        // --- ATENCIÓN: Modifica estos valores con los de tu base de datos ---
        $host = '127.0.0.1';        // o 'localhost'
        $db   = 'dosificacion_db';  // El nombre de tu base de datos
        $user = 'root';             // Tu usuario de MySQL
        $pass = '';                 // Tu contraseña de MySQL
        $charset = 'utf8mb4';

        mysqli_report(MYSQLI_REPORT_OFF);
        $this->db = @new mysqli($host, $user, $pass, $db);

        if ($this->db->connect_error) {
            throw new Exception('Fallo en la conexión a la base de datos: ' . $this->db->connect_error);
        }
        
        $this->db->set_charset($charset);
    }

    public function getMaterials($tableName) {
        $stmt = $this->db->prepare("SELECT * FROM `{$tableName}` ORDER BY id");
        if (!$stmt) {
            throw new Exception("Error al preparar la consulta: " . $this->db->error);
        }
        $stmt->execute();
        $result = $stmt->get_result();
        return $result->fetch_all(MYSQLI_ASSOC);
    }

    public function findOptimalMix($params) {
        $materialsForCalc = array_filter($params['materials'], fn($mat) => !empty($mat['use']));
        if (count($materialsForCalc) < 4) {
            return ['error' => 'Debe seleccionar al menos 4 materias primas.'];
        }

        $combinations = $this->getCombinations(array_values($materialsForCalc), 4);
        $overallBestSolution = null;

        foreach ($combinations as $combo) {
            $result = $this->optimizeCombination($combo, $params);
            if ($result && ($overallBestSolution === null || $result['cost'] < $overallBestSolution['cost'])) {
                $overallBestSolution = $result;
            }
        }

        if ($overallBestSolution) {
            return $this->formatResults($overallBestSolution, $params);
        } else {
            return ['error' => 'Combinación no factible. No se encontró solución que cumpla los rangos. Pruebe ampliando los rangos de calidad o seleccionando otros materiales.'];
        }
    }

    private function optimizeCombination($combo, $params) {
        $qualityRanges = $params['qualityRanges'];
        $bestSolutionForCombo = null;
        
        $currentBestTargets = [
            'fsc_t' => (floatval($qualityRanges['fsc_min']) + floatval($qualityRanges['fsc_max'])) / 2,
            'ms_t' => (floatval($qualityRanges['ms_min']) + floatval($qualityRanges['ms_max'])) / 2,
            'mf_t' => (floatval($qualityRanges['mf_min']) + floatval($qualityRanges['mf_max'])) / 2,
        ];
        
        for ($i = 0; $i < 500; $i++) {
            $candidateTargets = $this->generateCandidateTargets($currentBestTargets, $qualityRanges);
            $recipe = $this->solveForCombination($combo, $candidateTargets);

            if ($recipe && min($recipe) >= 0 && array_sum($recipe) > 99.9) {
                $harinaConPf = $this->calculateHarinaConPf($combo, $recipe);
                $modules = $this->calculateModules($harinaConPf);

                if ($this->isWithinRange($modules, $qualityRanges)) {
                    $cost = $this->calculateCost($harinaConPf, $combo, $recipe, $params);
                    if ($bestSolutionForCombo === null || $cost < $bestSolutionForCombo['cost']) {
                        $bestSolutionForCombo = ['materials' => $combo, 'recipe' => $recipe, 'cost' => $cost];
                        $currentBestTargets = $candidateTargets;
                    }
                }
            }
        }
        return $bestSolutionForCombo;
    }

    private function generateCandidateTargets($currentTargets, $ranges) {
        $fsc_range = floatval($ranges['fsc_max']) - floatval($ranges['fsc_min']);
        $ms_range = floatval($ranges['ms_max']) - floatval($ranges['ms_min']);
        $mf_range = floatval($ranges['mf_max']) - floatval($ranges['mf_min']);

        $candidate = [
            'fsc_t' => $currentTargets['fsc_t'] + (lcg_value() - 0.5) * ($fsc_range * 0.2),
            'ms_t' => $currentTargets['ms_t'] + (lcg_value() - 0.5) * ($ms_range * 0.2),
            'mf_t' => $currentTargets['mf_t'] + (lcg_value() - 0.5) * ($mf_range * 0.2),
        ];

        $candidate['fsc_t'] = max(floatval($ranges['fsc_min']), min(floatval($ranges['fsc_max']), $candidate['fsc_t']));
        $candidate['ms_t'] = max(floatval($ranges['ms_min']), min(floatval($ranges['ms_max']), $candidate['ms_t']));
        $candidate['mf_t'] = max(floatval($ranges['mf_min']), min(floatval($ranges['mf_max']), $candidate['mf_t']));
        
        return $candidate;
    }

    private function getCombinations($items, $k) {
        if ($k == 0) return [[]];
        if (count($items) < $k) return [];
        $first = $items[0];
        $rest = array_slice($items, 1);
        $combsWithoutFirst = $this->getCombinations($rest, $k);
        $combsWithFirst = [];
        foreach ($this->getCombinations($rest, $k - 1) as $comb) {
            array_unshift($comb, $first);
            $combsWithFirst[] = $comb;
        }
        return array_merge($combsWithFirst, $combsWithoutFirst);
    }
    
    private function solveForCombination($mats, $targets) {
        $A = [[], [], [], []];
        $b = [0, 0, 0, 100];
        foreach ($mats as $i => $mat) {
            $A[0][$i] = (100 * floatval($mat['cao'])) - floatval($targets['fsc_t']) * (2.8 * floatval($mat['sio2']) + 1.18 * floatval($mat['al2o3']) + 0.65 * floatval($mat['fe2o3']));
            $A[1][$i] = floatval($mat['sio2']) - floatval($targets['ms_t']) * (floatval($mat['al2o3']) + floatval($mat['fe2o3']));
            $A[2][$i] = floatval($mat['al2o3']) - floatval($targets['mf_t']) * floatval($mat['fe2o3']);
            $A[3][$i] = 1;
        }
        return $this->solveLinearSystem($A, $b);
    }

    private function solveLinearSystem($A, $b) {
        $n = count($A);
        for ($i = 0; $i < $n; $i++) {
            $maxEl = abs($A[$i][$i]);
            $maxRow = $i;
            for ($k = $i + 1; $k < $n; $k++) {
                if (abs($A[$k][$i]) > $maxEl) {
                    $maxEl = abs($A[$k][$i]);
                    $maxRow = $k;
                }
            }
            for ($k = $i; $k < $n; $k++) {
                $tmp = $A[$maxRow][$k];
                $A[$maxRow][$k] = $A[$i][$k];
                $A[$i][$k] = $tmp;
            }
            $tmp = $b[$maxRow];
            $b[$maxRow] = $b[$i];
            $b[$i] = $tmp;
            if (abs($A[$i][$i]) <= 1e-9) return null;
            for ($k = $i + 1; $k < $n; $k++) {
                $c = -$A[$k][$i] / $A[$i][$i];
                for ($j = $i; $j < $n; $j++) {
                    if ($i == $j) {
                        $A[$k][$j] = 0;
                    } else {
                        $A[$k][$j] += $c * $A[$i][$j];
                    }
                }
                $b[$k] += $c * $b[$i];
            }
        }
        $x = array_fill(0, $n, 0);
        for ($i = $n - 1; $i > -1; $i--) {
            $x[$i] = $b[$i] / $A[$i][$i];
            for ($k = $i - 1; $k > -1; $k--) {
                $b[$k] -= $A[$k][$i] * $x[$i];
            }
        }
        return $x;
    }

    private function calculateHarinaConPf($combo, $recipe) {
        $harina = [];
        if (empty($combo)) return $harina;
        
        foreach (array_keys($combo[0]) as $key) {
            if (is_numeric($combo[0][$key])) {
                $harina[$key] = 0;
                foreach ($combo as $idx => $mat) {
                    $harina[$key] += floatval($mat[$key]) * ($recipe[$idx] / 100);
                }
            }
        }
        return $harina;
    }

    private function calculateModules($harina) {
        $H = $harina;
        $denominator_fsc = 2.8 * floatval($H['sio2']) + 1.18 * floatval($H['al2o3']) + 0.65 * floatval($H['fe2o3']);
        $fsc = ($denominator_fsc > 0) ? (100 * floatval($H['cao'])) / $denominator_fsc : 0;
        $denominator_ms = floatval($H['al2o3']) + floatval($H['fe2o3']);
        $ms = ($denominator_ms > 0) ? floatval($H['sio2']) / $denominator_ms : 0;
        $denominator_mf = floatval($H['fe2o3']);
        $mf = ($denominator_mf > 0) ? floatval($H['al2o3']) / $denominator_mf : 0;
        return ['fsc' => $fsc, 'ms' => $ms, 'mf' => $mf];
    }

    private function isWithinRange($modules, $ranges) {
        return ($modules['fsc'] >= floatval($ranges['fsc_min']) && $modules['fsc'] <= floatval($ranges['fsc_max']) &&
                $modules['ms'] >= floatval($ranges['ms_min']) && $modules['ms'] <= floatval($ranges['ms_max']) &&
                $modules['mf'] >= floatval($ranges['mf_min']) && $modules['mf'] <= floatval($ranges['mf_max']));
    }

    private function calculateCost($harinaConPf, $combo, $recipe, $params) {
        $caloricConsumption = floatval($params['caloricConsumption']);
        $fuelCaloricValue = floatval($params['fuelCaloricValue']);
        $fuelAshPercent = floatval($params['fuelAshPercent']);
        
        $ashPercentInClinker = ($caloricConsumption / $fuelCaloricValue) * ($fuelAshPercent / 100) * 100;
        $tonHarinaPerTonCk = (100 - $ashPercentInClinker) / (100 - floatval($harinaConPf['loi']));

        $cost = 0;
        foreach ($combo as $i => $mat) {
            $tonMatPerTonCk = ($recipe[$i] / 100) * $tonHarinaPerTonCk;
            $cost += $tonMatPerTonCk * (floatval($mat['cost']) + floatval($mat['freight']));
        }
        return $cost;
    }
    
    private function formatResults($solution, $params) {
        $caloricConsumption = floatval($params['caloricConsumption']);
        $fuelCaloricValue = floatval($params['fuelCaloricValue']);
        $fuelAshPercent = floatval($params['fuelAshPercent']);
        $ashComposition = $params['ashComposition'];
        $allMaterials = $params['materials'];
        $combo = $solution['materials'];
        $recipe = $solution['recipe'];

        $harinaConPf = $this->calculateHarinaConPf($combo, $recipe);
        $ashPercentInClinker = ($caloricConsumption / $fuelCaloricValue) * $fuelAshPercent;
        $tonHarinaPerTonCk = (100 - $ashPercentInClinker) / (100 - floatval($harinaConPf['loi']));

        $massBalance = [];
        $materialsWithFlows = [];
        $recipeMap = [];
        
        foreach($combo as $i => $mat) {
            $recipeMap[$mat['name']] = $recipe[$i];
        }

        foreach ($allMaterials as $mat) {
            $percentage = $recipeMap[$mat['name']] ?? 0;
            $tonMatPerTonCk = ($percentage / 100) * $tonHarinaPerTonCk;
            $tonHumeda = (100 - floatval($mat['moisture'])) > 0 ? $tonMatPerTonCk / ((100 - floatval($mat['moisture'])) / 100) : 0;
            
            $massBalance[] = ['name' => $mat['name'], 'dryTon' => $tonMatPerTonCk, 'wetTon' => $tonHumeda];
            $mat['flow'] = $tonHumeda;
            $mat['recipePercentage'] = $percentage;
            $materialsWithFlows[] = $mat;
        }

        // --- Final Clinker Composition ---
        $oxides = ['sio2', 'al2o3', 'fe2o3', 'cao', 'mgo', 'na2o', 'k2o', 'so3'];
        $sumSinLoi = 0;
        foreach($oxides as $ox) { $sumSinLoi += floatval($harinaConPf[$ox]); }
        
        $harinaSinPf = [];
        foreach($oxides as $ox) {
            $harinaSinPf[$ox] = $sumSinLoi > 0 ? (floatval($harinaConPf[$ox]) / $sumSinLoi) * 100 : 0;
        }

        $clinkerComposition = [];
        foreach($oxides as $ox_lc) {
            $ox_uc = strtoupper($ox_lc);
            $clinkerComposition[$ox_uc] = $harinaSinPf[$ox_lc] * (1 - $ashPercentInClinker / 100) + floatval($ashComposition[$ox_uc]) * ($ashPercentInClinker / 100);
        }

        $C = $clinkerComposition;
        $clinkerQuality = [
            'fsc' => ($C['SiO2'] > 0) ? 100 * $C['CaO'] / (2.8 * $C['SiO2'] + 1.18 * $C['Al2O3'] + 0.65 * $C['Fe2O3']) : 0,
            'ms' => (($C['Al2O3'] + $C['Fe2O3']) > 0) ? $C['SiO2'] / ($C['Al2O3'] + $C['Fe2O3']) : 0,
            'mf' => ($C['Fe2O3'] > 0) ? $C['Al2O3'] / $C['Fe2O3'] : 0
        ];
        $clinkerQuality['c3s'] = (4.071*$C['CaO']) - (7.6*$C['SiO2']) - (6.718*$C['Al2O3']) - (1.43*$C['Fe2O3']) - (2.852*$C['SO3']);
        $clinkerQuality['c2s'] = (2.867*$C['SiO2']) - (0.7544 * $clinkerQuality['c3s']);
        $clinkerQuality['c3a'] = (2.65*$C['Al2O3']) - (1.692*$C['Fe2O3']);
        $clinkerQuality['c4af'] = (3.043*$C['Fe2O3']);

        return [
            'cost' => $solution['cost'],
            'recipe' => $recipeMap,
            'massBalance' => $massBalance,
            'materialsWithFlows' => $materialsWithFlows,
            'harinaQuality' => $this->calculateModules($harinaConPf),
            'clinkerQuality' => $clinkerQuality,
            'clinkerComposition' => $clinkerComposition
        ];
    }
}