"""도로명주소 API를 흉내 낸다. 응답 모양은 docs/specs/saved-places.md를 따른다."""

from urllib.parse import parse_qs

import httpx

SEARCH_KEY = "JUSO-SEARCH-SECRET"
COORD_KEY = "JUSO-COORD-SECRET"

ADDRESS = "서울특별시 송파구 올림픽로 300 (신천동)"
CODE = {
    "adm_cd": "1171010200",
    "rn_mgt_sn": "117103123001",
    "udrt_yn": "0",
    "buld_mnnm": 300,
    "buld_slno": 0,
}


def juso(address=ADDRESS, **part):
    return {
        "roadAddr": address,
        "roadAddrPart1": address.split(" (")[0],
        "jibunAddr": "서울특별시 송파구 신천동 29 롯데월드타워앤드롯데월드몰",
        "admCd": "1171010200",
        "rnMgtSn": "117103123001",
        "udrtYn": "0",
        "buldMnnm": "300",
        "buldSlno": "0",
        **part,
    }


def results(items, total=None, code="0"):
    common = {
        "totalCount": str(len(items or []) if total is None else total),
        "errorCode": code,
        "errorMessage": "정상",
    }
    return {"results": {"common": common, "juso": items}}


class FakeJuso:
    """search와 coord에 넣은 답을 차례 없이 돌려주고, 받은 요청을 모은다."""

    def __init__(self):
        self.search = results([juso()])
        # 석촌호수 근처 (37.5096, 127.1028)
        self.coord = results([{"entX": "964895.9", "entY": "1945665.5"}])
        self.requests = []

    def handle(self, request):
        assert request.url.host == "business.juso.go.kr"
        name = request.url.path
        replies = {
            "/addrlink/addrLinkApi.do": self.search,
            "/addrlink/addrCoordApi.do": self.coord,
        }
        form = {key: value for key, [value] in parse_qs(request.content.decode()).items()}
        self.requests.append((name.rsplit("/", 1)[1], request, form))
        reply = replies[name]
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, httpx.Response) else httpx.Response(200, json=reply)

    def client(self):
        return httpx.AsyncClient(transport=httpx.MockTransport(self.handle))
