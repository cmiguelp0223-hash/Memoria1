<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Simulador de Procesos de Dosificación</title>
    <!-- Bootstrap CSS -->
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
    <!-- Custom CSS -->
    <link rel="stylesheet" href="assets/css/style.css">
</head>
<body class="bg-light">

    <div class="container-fluid p-4">
        <header class="text-center mb-4">
            <h1 class="display-5 fw-bold">Simulador de Procesos de Dosificación</h1>
            <p class="text-muted">Arquitectura MVC con PHP y MySQL</p>
        </header>

        <!-- Navegación de Módulos -->
        <ul class="nav nav-pills justify-content-center mb-4" id="mode-tabs">
            <li class="nav-item">
                <a class="nav-link active" href="#" data-module="raw_meal">Harina Cruda</a>
            </li>
            <li class="nav-item">
                <a class="nav-link" href="#" data-module="cement">Cemento</a>
            </li>
            <li class="nav-item">
                <a class="nav-link" href="#" data-module="coal">Carbón</a>
            </li>
        </ul>

        <!-- Contenedor principal de la aplicación -->
        <main id="app-container">
            <!-- El contenido de los módulos se renderizará aquí con JavaScript -->
        </main>
    </div>

    <!-- jQuery -->
    <script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>
    <!-- Bootstrap JS Bundle -->
    <script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"></script>
    <!-- Custom App Logic -->
    <script src="assets/js/app.js"></script>
</body>
</html>