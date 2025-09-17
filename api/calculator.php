<?php
// Silenciar todos los errores y advertencias para asegurar una salida JSON limpia
error_reporting(0);
ini_set('display_errors', 0);

header('Content-Type: application/json');
require_once('../models/CalculatorModel.php');

// Bloque Try-Catch para manejar errores fatales (ej. conexión a DB)
try {
    $model = new CalculatorModel();
    
    $action = $_REQUEST['action'] ?? null;
    $module = $_REQUEST['module'] ?? null;
    
    switch ($action) {
        case 'getMaterials':
            $tableMap = [
                'raw_meal' => 'raw_meal_materials',
                'cement' => 'cement_materials',
                'coal' => 'coal_materials'
            ];
            if (isset($tableMap[$module])) {
                echo json_encode(['data' => $model->getMaterials($tableMap[$module])]);
            } else {
                http_response_code(400);
                echo json_encode(['error' => 'Módulo no válido.']);
            }
            break;

        case 'calculateRawMeal':
            $params = json_decode(file_get_contents('php://input'), true);
            echo json_encode($model->findOptimalMix($params));
            break;

        default:
            http_response_code(404);
            echo json_encode(['error' => 'Acción no reconocida.']);
            break;
    }

} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode([
        'error' => 'Error crítico en el servidor.',
        'details' => $e->getMessage()
    ]);
}