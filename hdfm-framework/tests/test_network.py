"""Hand-checkable edge-set tests for the four comparison networks."""

import pytest

from hdfm.landscape import Landscape, Patch
from hdfm.network import (
    build_delaunay_triangulation,
    build_gabriel_graph,
    build_knn_network,
    build_threshold_network,
)


def _landscape(points):
    """Build a landscape from ``(patch_id, x, y)`` triples."""
    return Landscape([
        Patch(id=patch_id, x=x, y=y, area=10.0)
        for patch_id, x, y in points
    ])


def _assert_undirected_edges(actual, expected):
    """Compare undirected edge sets and reject duplicate edges."""
    normalized = [tuple(sorted(edge)) for edge in actual]
    assert len(normalized) == len(set(normalized))
    expected_normalized = {tuple(sorted(edge)) for edge in expected}
    assert set(normalized) == expected_normalized


def test_gabriel_square_records_boundary_diagonals():
    """A square returns its four sides and both diagonals.

    For diagonal (0, 0)-(2, 2), the circle center is (1, 1) and the radius is
    sqrt(2). The other two corners are also sqrt(2) from the center, and the
    same holds for diagonal (2, 0)-(0, 2). The builder rejects a patch only
    when its distance to the center is strictly less than the radius, so
    corners on the circle boundary do not block either diagonal.
    """
    landscape = _landscape([
        (10, 0, 0),
        (20, 2, 0),
        (30, 2, 2),
        (40, 0, 2),
    ])

    edges = build_gabriel_graph(landscape)

    _assert_undirected_edges(edges, {
        (10, 20), (20, 30), (30, 40), (40, 10),
        (10, 30), (20, 40),
    })


def test_gabriel_interior_point_blocks_long_edge():
    """An interior point inside a diameter circle blocks only that edge.

    For (0, 0)-(4, 0), the circle center is (2, 0), radius 2, and (2, 1) is
    distance 1 from the center, so edge (10, 20) is excluded. For each other
    pair, the third point is sqrt(37)/2 from the midpoint, outside a circle
    of radius sqrt(5)/2, so both shorter edges remain.
    """
    landscape = _landscape([
        (10, 0, 0),
        (20, 4, 0),
        (30, 2, 1),
    ])

    edges = build_gabriel_graph(landscape)

    _assert_undirected_edges(edges, {(10, 30), (20, 30)})


def test_delaunay_quadrilateral_picks_empty_circumcircle_diagonal():
    """Delaunay connects a quadrilateral's hull plus diagonal BD.

    For A(0, 0), B(4, 0), C(4, 3), D(2, 2), triangle ABD has circumcenter
    (2, 0) and squared radius 4; C is squared distance 13 from that center.
    Triangle BCD has circumcenter (3.5, 1.5) and squared radius 2.5; A is
    squared distance 14.5 from it. Both circumcircles are empty, so BD is
    the Delaunay diagonal rather than AC.
    """
    landscape = _landscape([
        (10, 0, 0),
        (20, 4, 0),
        (30, 4, 3),
        (40, 2, 2),
    ])

    edges = build_delaunay_triangulation(landscape)

    _assert_undirected_edges(edges, {
        (10, 20), (20, 30), (30, 40), (40, 10), (20, 40),
    })


def test_knn_returns_union_of_two_nearest_neighbors():
    """k-NN merges each patch's neighbors, even when selection is one-way.

    Patches lie at x = 0, 2, 6, 11 (IDs 10, 20, 30, 40). Their two nearest
    neighbors are: 10 -> {20, 30}, 20 -> {10, 30}, 30 -> {20, 40}, and
    40 -> {30, 20}. Their undirected union has the five edges below; (20, 40)
    is chosen only by 40 and (10, 30) only by 10.
    """
    landscape = _landscape([
        (10, 0, 0),
        (20, 2, 0),
        (30, 6, 0),
        (40, 11, 0),
    ])

    edges = build_knn_network(landscape, k=2)

    _assert_undirected_edges(edges, {
        (10, 20), (10, 30), (20, 30), (20, 40), (30, 40),
    })


def test_knn_k1_includes_non_mutual_choice():
    """With k=1, a chain forms even though only one choice is mutual.

    At x = 0, 10, 13, 14, the nearest neighbor of each ID is 10 -> 20
    (distance 10), 20 -> 30 (distance 3), 30 -> 40 (distance 1), and
    40 -> 30 (distance 1). The union is the three-edge path 10-20-30-40.
    """
    landscape = _landscape([
        (10, 0, 0),
        (20, 10, 0),
        (30, 13, 0),
        (40, 14, 0),
    ])

    edges = build_knn_network(landscape, k=1)

    _assert_undirected_edges(edges, {(10, 20), (20, 30), (30, 40)})


@pytest.mark.parametrize(
    ("threshold", "expected"),
    [
        # 30-40 has distance exactly 5: excluded at threshold 5, included at 6.
        (5.0, {(10, 20), (20, 30)}),
        (6.0, {(10, 20), (20, 30), (30, 40)}),
    ],
)
def test_threshold_uses_strictly_less_than_distance(threshold, expected):
    """Edges are kept only for distance < threshold on a line.

    Positions x = 0, 3, 7, 12 give pairwise distances 3 (10-20), 4 (20-30),
    5 (30-40), 7 (10-30), 9 (20-40), and 12 (10-40). At threshold 5, patch 40
    is disconnected because its nearest patch is exactly distance 5 away.
    """
    landscape = _landscape([
        (10, 0, 0),
        (20, 3, 0),
        (30, 7, 0),
        (40, 12, 0),
    ])

    edges = build_threshold_network(landscape, threshold)

    _assert_undirected_edges(edges, expected)
