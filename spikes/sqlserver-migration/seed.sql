-- Semilla canónica §3.4 de «Pedidos» para un SQL Server origen (homologación #3).
-- Mismos ids/datos que core/test/fixtures/pedidos-seam/seed.json: la fuente ES el
-- oráculo (V2 concilia el SQL Server origen contra el PostgreSQL destino migrado).
IF DB_ID('pedidos') IS NULL CREATE DATABASE pedidos;
GO
USE pedidos;
GO
IF OBJECT_ID('pedido', 'U') IS NOT NULL DROP TABLE pedido;
IF OBJECT_ID('cliente', 'U') IS NOT NULL DROP TABLE cliente;
GO
CREATE TABLE cliente (
  id     INT PRIMARY KEY,
  nombre NVARCHAR(120) NOT NULL,
  email  NVARCHAR(200) NOT NULL
);
CREATE TABLE pedido (
  id             INT PRIMARY KEY,
  cliente_id     INT NOT NULL,
  monto          DECIMAL(12, 2) NOT NULL,
  estado         NVARCHAR(20) NOT NULL,
  fecha_creacion DATETIME2 NOT NULL
);
GO
INSERT INTO cliente (id, nombre, email) VALUES
  (1, 'Ada Lovelace', 'ada@example.com'),
  (2, 'Alan Turing', 'alan@example.com'),
  (3, 'Grace Hopper', 'grace@example.com'),
  (4, 'Edsger Dijkstra', 'edsger@example.com');
INSERT INTO pedido (id, cliente_id, monto, estado, fecha_creacion) VALUES
  (1, 1, 1250.00, 'confirmado', '2026-01-15 10:30'),
  (2, 2,  890.50, 'pendiente',  '2026-01-16 09:15'),
  (3, 1, 4300.00, 'pendiente',  '2026-01-18 14:05'),
  (4, 3,  275.75, 'confirmado', '2026-01-20 11:40'),
  (5, 4, 15990.00, 'pendiente', '2026-02-02 16:20'),
  (6, 2,   60.00, 'confirmado', '2026-02-05 08:00');
GO
